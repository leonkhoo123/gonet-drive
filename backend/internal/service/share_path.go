package service

import (
	"errors"
	"fmt"
	"os"
	"path"
	"path/filepath"
	"strings"
	"time"

	"go-file-server/internal/config"
	"go-file-server/internal/middleware"
	"go-file-server/internal/repository"
	"go-file-server/internal/util"
)

// ErrShareForbidden identifies a denied share path, authority, or operation.
// Controllers can map it to HTTP 403 without exposing internal filesystem paths.
var ErrShareForbidden = errors.New("share operation is not allowed")

// ShareScope is the authorization data supplied by the share middleware. Path
// is the guest-facing repository path, not an absolute on-disk path. ShareID
// and Repo are optional for direct service tests; authenticated requests include
// them so queued mutations can detect authority/path changes before running.
type ShareScope struct {
	AuthorizedPath string
	Authority      string
	ShareID        string
	Repo           repository.SharingRepository
}

type resolvedShareScope struct {
	cfg                   *config.CloudConfig
	input                 ShareScope
	absRepoRoot           string
	realRepoRoot          string
	authorizedPath        string
	authorizedLexicalRoot string
	authorizedRealRoot    string
	rootInfo              os.FileInfo
	binRooted             bool
	binRealRoot           string
	reserveRealRoot       string
}

// SharePath describes a validated request target. RealPath may not exist when
// allowMissing was requested; every existing ancestor has nevertheless been
// resolved and checked against the share and repository roots.
type SharePath struct {
	ClientPath       string
	RealPath         string
	LexicalPath      string
	RelativePath     string
	Info             os.FileInfo
	IsRoot           bool
	IsRepositoryRoot bool
	IsInternalRoot   bool
	rootRequested    bool
}

type shareOperation int

const (
	shareOpListOrProperties shareOperation = iota
	shareOpDownload
	shareOpMedia
	shareOpUpload
	shareOpCreateFolder
	shareOpRename
	shareOpCopy
	shareOpMove
	shareOpSoftDelete
	shareOpPermanentDelete
)

func shareForbidden(format string, args ...any) error {
	return fmt.Errorf("%w: %s", ErrShareForbidden, fmt.Sprintf(format, args...))
}

// ResolveSharePath validates a request path for a share. Set allowMissing only
// for a new destination or an operation that deliberately tolerates missing
// source files. A missing target is never accepted if it is a dangling symlink.
func ResolveSharePath(cfg *config.CloudConfig, scope ShareScope, requestedPath string, allowMissing bool) (*SharePath, error) {
	resolved, err := resolveShareScope(cfg, scope)
	if err != nil {
		return nil, err
	}
	if err := resolved.authorize(shareOpListOrProperties); err != nil {
		return nil, err
	}
	return resolved.resolveRequestTarget(requestedPath, allowMissing)
}

// ResolveShareContentPath applies the content-read policy used by media URLs.
// An ordinary share may read an internal symlink contained by its authorized
// root, while all recycle-bin media access is denied.
func ResolveShareContentPath(cfg *config.CloudConfig, scope ShareScope, requestedPath string) (*SharePath, error) {
	resolved, err := resolveShareScope(cfg, scope)
	if err != nil {
		return nil, err
	}
	if err := resolved.authorize(shareOpMedia); err != nil {
		return nil, err
	}
	return resolved.resolveRequestTarget(requestedPath, false)
}

// ShareRepoRelativePath returns the repository-relative path required by the
// shared media-serving functions. The input must already be a validated target.
func ShareRepoRelativePath(cfg *config.CloudConfig, target *SharePath) (string, error) {
	realRepoRoot, err := util.RealRepoRoot(cfg.Server.FileRoot)
	if err != nil {
		return "", err
	}
	relative, err := filepath.Rel(realRepoRoot, target.RealPath)
	if err != nil || relative == ".." || strings.HasPrefix(relative, ".."+string(filepath.Separator)) || filepath.IsAbs(relative) {
		return "", shareForbidden("media path is outside the repository")
	}
	return filepath.ToSlash(relative), nil
}

func resolveShareScope(cfg *config.CloudConfig, input ShareScope) (*resolvedShareScope, error) {
	if cfg == nil {
		return nil, shareForbidden("share configuration is unavailable")
	}
	if input.Authority != "view" && input.Authority != "modify" {
		return nil, shareForbidden("invalid share authority")
	}

	authorizedPath, err := util.NormalizeRepoClientPath(input.AuthorizedPath)
	if err != nil {
		return nil, shareForbidden("invalid authorized share path")
	}
	binRooted := isVirtualRecycleBinPath(authorizedPath)
	if !binRooted && containsProtectedListComponent(authorizedPath) {
		return nil, shareForbidden("the authorized share path is internal storage")
	}
	if binRooted {
		binRelative := strings.TrimPrefix(authorizedPath, util.RecycleBinVirtualPath)
		binRelative = strings.TrimPrefix(binRelative, "/")
		if containsProtectedListComponent(binRelative) {
			return nil, shareForbidden("the authorized recycle-bin path contains internal storage")
		}
	}

	absRepoRoot, err := util.CanonicalRepoRoot(cfg.Server.FileRoot)
	if err != nil {
		return nil, err
	}
	realRepoRoot, err := util.RealRepoRoot(absRepoRoot)
	if err != nil {
		return nil, err
	}
	authorizedLexicalRoot, err := util.SanitizeRepoPath(absRepoRoot, authorizedPath)
	if err != nil {
		return nil, shareForbidden("invalid authorized share path")
	}
	authorizedRealRoot, err := util.SanitizeRepoPathResolved(absRepoRoot, authorizedPath)
	if err != nil {
		if os.IsNotExist(err) {
			return nil, err
		}
		return nil, shareForbidden("the authorized share root is outside the repository or internal storage")
	}
	if !isPathWithinRoot(realRepoRoot, authorizedRealRoot) {
		return nil, shareForbidden("the authorized share root is outside the repository")
	}
	rootInfo, err := os.Stat(authorizedRealRoot)
	if err != nil {
		return nil, err
	}
	if !rootInfo.IsDir() && !rootInfo.Mode().IsRegular() {
		return nil, shareForbidden("the authorized share root is not a regular file or directory")
	}

	if !isPathWithinRoot(absRepoRoot, authorizedLexicalRoot) {
		return nil, shareForbidden("the authorized share root is outside the repository")
	}
	realRootRel, err := filepath.Rel(realRepoRoot, authorizedRealRoot)
	if err != nil || (!binRooted && containsProtectedListComponent(realRootRel)) {
		return nil, shareForbidden("the authorized share root resolves to internal storage")
	}
	if !binRooted && authorizedPath != "/" && authorizedRealRoot == realRepoRoot {
		return nil, shareForbidden("a share root cannot alias the repository root")
	}

	reserveRealRoot := filepath.Join(realRepoRoot, util.CloudReserveDirName)
	if realReserve, reserveErr := filepath.EvalSymlinks(filepath.Join(absRepoRoot, util.CloudReserveDirName)); reserveErr == nil {
		reserveRealRoot = filepath.Clean(realReserve)
	}
	binRealRoot := filepath.Join(reserveRealRoot, util.CloudDeleteDirName)
	if binRooted {
		binRealRoot, err = filepath.EvalSymlinks(util.RecycleBinPath(absRepoRoot))
		if err != nil {
			return nil, err
		}
		binRealRoot = filepath.Clean(binRealRoot)
		if !isPathWithinRoot(realRepoRoot, binRealRoot) || !isPathWithinRoot(binRealRoot, authorizedRealRoot) {
			return nil, shareForbidden("the authorized share root is outside the recycle bin")
		}
	}

	resolved := &resolvedShareScope{
		cfg:                   cfg,
		input:                 input,
		absRepoRoot:           absRepoRoot,
		realRepoRoot:          realRepoRoot,
		authorizedPath:        authorizedPath,
		authorizedLexicalRoot: authorizedLexicalRoot,
		authorizedRealRoot:    authorizedRealRoot,
		rootInfo:              rootInfo,
		binRooted:             binRooted,
		binRealRoot:           binRealRoot,
		reserveRealRoot:       reserveRealRoot,
	}
	if err := resolved.revalidateDatabaseScope(); err != nil {
		return nil, err
	}
	return resolved, nil
}

func (scope *resolvedShareScope) revalidateDatabaseScope() error {
	if scope.input.ShareID == "" || scope.input.Repo == nil {
		return nil
	}
	share, err := scope.input.Repo.GetByID(scope.input.ShareID)
	if err != nil {
		return shareForbidden("the share no longer exists")
	}
	if share.Blocked || (!share.IsNeverExpires() && !time.Now().Before(share.ExpiresAt)) {
		return shareForbidden("the share is blocked or expired")
	}

	claims := &middleware.ShareTokenClaims{
		ShareID:        scope.input.ShareID,
		AuthorizedPath: scope.authorizedPath,
		Authority:      scope.input.Authority,
	}
	effective, err := middleware.EffectiveShareClaims(claims, share)
	if err != nil || effective.AuthorizedPath != scope.authorizedPath || effective.Authority != scope.input.Authority {
		return shareForbidden("share authority or path changed; verify the share again")
	}
	return nil
}

func (scope *resolvedShareScope) authorize(operation shareOperation) error {
	if scope.input.Authority != "view" && scope.input.Authority != "modify" {
		return shareForbidden("invalid share authority")
	}

	switch operation {
	case shareOpListOrProperties:
		return nil
	case shareOpDownload, shareOpMedia:
		if scope.binRooted {
			return shareForbidden("content downloads are not allowed inside the recycle bin")
		}
		return nil
	}

	if scope.input.Authority != "modify" {
		return shareForbidden("the share does not have modify authority")
	}
	if !scope.rootInfo.IsDir() {
		return shareForbidden("single-file shares are read-only")
	}

	if scope.binRooted {
		if operation != shareOpPermanentDelete {
			return shareForbidden("this operation is not allowed inside the recycle bin")
		}
	}
	if operation == shareOpSoftDelete && scope.binRooted {
		return shareForbidden("use permanent deletion inside the recycle bin")
	}
	return nil
}

func (scope *resolvedShareScope) resolveRequestTarget(requestedPath string, allowMissing bool) (*SharePath, error) {
	_, clientPath, relativePath, rawRootRequested, err := buildShareClientPaths(scope.authorizedPath, requestedPath)
	if err != nil {
		return nil, shareForbidden("invalid request path")
	}
	if !scope.allowedClientPath(clientPath) {
		return nil, shareForbidden("the requested path is internal storage or outside the authorized share")
	}

	lexicalPath, err := util.SanitizeRepoPath(scope.absRepoRoot, clientPath)
	if err != nil || !isPathWithinRoot(scope.authorizedLexicalRoot, lexicalPath) {
		return nil, shareForbidden("the requested path is outside the authorized share")
	}

	realPath, info, err := scope.resolveFilesystemTarget(lexicalPath, allowMissing)
	if err != nil {
		if os.IsNotExist(err) {
			return nil, err
		}
		return nil, shareForbidden("the requested path cannot be resolved safely")
	}
	if !isPathWithinRoot(scope.realRepoRoot, realPath) || !isPathWithinRoot(scope.authorizedRealRoot, realPath) {
		return nil, shareForbidden("the resolved path is outside the authorized share")
	}
	if !scope.allowedRealPath(realPath) {
		return nil, shareForbidden("the resolved path is internal storage or outside the authorized share")
	}
	if info != nil && !info.IsDir() && !info.Mode().IsRegular() {
		return nil, shareForbidden("the requested path is not a regular file or directory")
	}

	target := &SharePath{
		ClientPath:       clientPath,
		RealPath:         realPath,
		LexicalPath:      lexicalPath,
		RelativePath:     relativePath,
		Info:             info,
		rootRequested:    rawRootRequested,
		IsRoot:           rawRootRequested || lexicalPath == scope.authorizedLexicalRoot || realPath == scope.authorizedRealRoot,
		IsRepositoryRoot: lexicalPath == scope.absRepoRoot || realPath == scope.realRepoRoot,
		IsInternalRoot:   realPath == scope.reserveRealRoot || realPath == scope.binRealRoot,
	}
	return target, nil
}

func (scope *resolvedShareScope) resolveFilesystemTarget(lexicalPath string, allowMissing bool) (string, os.FileInfo, error) {
	info, statErr := os.Stat(lexicalPath)
	if statErr == nil {
		realPath, err := filepath.EvalSymlinks(lexicalPath)
		if err != nil {
			return "", nil, err
		}
		return filepath.Clean(realPath), info, nil
	}
	if !allowMissing {
		return "", nil, statErr
	}

	// A dangling final symlink exists, and must never be treated as a new path.
	if _, lstatErr := os.Lstat(lexicalPath); lstatErr == nil {
		return "", nil, shareForbidden("dangling symlinks cannot be used as share paths")
	} else if !os.IsNotExist(lstatErr) {
		return "", nil, lstatErr
	}

	ancestor := lexicalPath
	for {
		if !isPathWithinRoot(scope.authorizedLexicalRoot, ancestor) {
			return "", nil, shareForbidden("the new path has no existing ancestor inside the share")
		}
		if _, lstatErr := os.Lstat(ancestor); lstatErr == nil {
			realAncestor, evalErr := filepath.EvalSymlinks(ancestor)
			if evalErr != nil {
				return "", nil, evalErr
			}
			missingRelative, relErr := filepath.Rel(ancestor, lexicalPath)
			if relErr != nil {
				return "", nil, relErr
			}
			realTarget := filepath.Join(filepath.Clean(realAncestor), missingRelative)
			if !isPathWithinRoot(scope.authorizedRealRoot, filepath.Clean(realAncestor)) {
				return "", nil, shareForbidden("the existing ancestor resolves outside the share")
			}
			return filepath.Clean(realTarget), nil, nil
		} else if !os.IsNotExist(lstatErr) {
			return "", nil, lstatErr
		}

		parent := filepath.Dir(ancestor)
		if parent == ancestor {
			return "", nil, os.ErrNotExist
		}
		ancestor = parent
	}
}

func (scope *resolvedShareScope) allowedClientPath(clientPath string) bool {
	if !util.ClientPathWithinRoot(scope.authorizedPath, clientPath) {
		return false
	}
	if !scope.binRooted {
		return !containsProtectedListComponent(clientPath)
	}
	binRelative := strings.TrimPrefix(clientPath, scope.authorizedPath)
	binRelative = strings.TrimPrefix(binRelative, "/")
	return !containsProtectedListComponent(binRelative)
}

func (scope *resolvedShareScope) allowedRealPath(realPath string) bool {
	if !isPathWithinRoot(scope.authorizedRealRoot, realPath) {
		return false
	}
	relative, err := filepath.Rel(scope.realRepoRoot, realPath)
	if err != nil {
		return false
	}
	if !scope.binRooted {
		return !containsProtectedListComponent(relative)
	}
	if !isPathWithinRoot(scope.binRealRoot, realPath) {
		return false
	}
	binRelative, err := filepath.Rel(scope.binRealRoot, realPath)
	return err == nil && !containsProtectedListComponent(binRelative)
}

func (scope *resolvedShareScope) rejectProtectedSource(target *SharePath) error {
	if target.IsRoot || target.IsRepositoryRoot || target.IsInternalRoot {
		return shareForbidden("the authorized share root and repository internal roots cannot be modified")
	}
	if target.RealPath == scope.authorizedRealRoot {
		return shareForbidden("the resolved source is the authorized share root")
	}
	return nil
}

// buildShareClientPaths interprets all request paths relative to the authorized
// share root. The leading slash is retained in the returned client path for
// display, but never makes a guest request an absolute repository path.
func buildShareClientPaths(authorizedPath, requestedPath string) (string, string, string, bool, error) {
	authorizedPath, err := util.NormalizeRepoClientPath(authorizedPath)
	if err != nil {
		return "", "", "", false, err
	}
	rawRootRequested := isRawShareRootRequest(authorizedPath, requestedPath)
	if requestedPath == "" || requestedPath == "." || requestedPath == "/" {
		return authorizedPath, authorizedPath, ".", true, nil
	}
	if strings.IndexByte(requestedPath, 0) >= 0 {
		return "", "", "", false, fmt.Errorf("path contains a null byte")
	}

	relativePath := filepath.ToSlash(requestedPath)
	relativePath = strings.TrimLeft(relativePath, "/")
	if relativePath == "" || relativePath == "." {
		return authorizedPath, authorizedPath, ".", true, nil
	}
	if err := util.ValidateRepoPath(relativePath); err != nil {
		return "", "", "", false, err
	}
	relativePath = path.Clean(relativePath)
	clientPath := path.Join(authorizedPath, relativePath)
	if !util.ClientPathWithinRoot(authorizedPath, clientPath) {
		return "", "", "", false, util.ErrPathOutsideRoot
	}
	return authorizedPath, clientPath, relativePath, rawRootRequested, nil
}

func isRawShareRootRequest(authorizedPath, requestedPath string) bool {
	if requestedPath == "" || requestedPath == "." || requestedPath == "/" {
		return true
	}
	normalized, err := util.NormalizeRepoClientPath(requestedPath)
	return err == nil && normalized == authorizedPath
}

func shareDisplayPath(authorizedPath, clientPath string) string {
	if authorizedPath == "/" {
		return clientPath
	}
	if clientPath == authorizedPath {
		return "/"
	}
	relative := strings.TrimPrefix(clientPath, authorizedPath)
	if relative == "" {
		return "/"
	}
	return relative
}
