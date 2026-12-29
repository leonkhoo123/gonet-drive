package util

import (
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path"
	"path/filepath"
	"strings"
)

// UniqueNaming selects the suffix format used when a destination already
// exists.
type UniqueNaming int

const (
	// UniqueSpaced produces "name (1).ext".
	UniqueSpaced UniqueNaming = iota
	// UniqueCompact produces "name(1).ext".
	UniqueCompact
)

// RootedFSOptions configures policy hooks for a RootedFS.
type RootedFSOptions struct {
	// AllowedRealPath reports whether a fully resolved real path is allowed.
	// Nil allows every path contained by the rooted directory.
	AllowedRealPath func(realPath string) bool
	// Forbidden builds the error returned for policy denials. Nil uses
	// fmt.Errorf so callers without a custom policy receive ordinary errors.
	Forbidden func(format string, args ...any) error
	// LexicalRoot is the absolute lexical path corresponding to the open root.
	// It is required by ResolveLexicalPath.
	LexicalRoot string
	// ProtectedRoots are real paths that ValidateSourceTree must reject when a
	// source resolves exactly to them.
	ProtectedRoots []string
	// ProtectedSubtrees are real directory trees that ValidateSourceTree must
	// reject as source content.
	ProtectedSubtrees []string
}

// RootedFS wraps an open os.Root with real-path conversion and shared,
// containment-safe filesystem primitives.
type RootedFS struct {
	root              *os.Root
	realRoot          string
	lexicalRoot       string
	allowedRealPath   func(realPath string) bool
	forbidden         func(format string, args ...any) error
	protectedRoots    map[string]struct{}
	protectedSubtrees []string
}

// NewRootedFS wraps root. The caller retains ownership of root until Close.
func NewRootedFS(root *os.Root, realRoot string, opts RootedFSOptions) *RootedFS {
	protected := make(map[string]struct{}, len(opts.ProtectedRoots))
	for _, protectedRoot := range opts.ProtectedRoots {
		if protectedRoot == "" {
			continue
		}
		protected[filepath.Clean(protectedRoot)] = struct{}{}
	}
	protectedSubtrees := make([]string, 0, len(opts.ProtectedSubtrees))
	for _, subtree := range opts.ProtectedSubtrees {
		if subtree == "" {
			continue
		}
		protectedSubtrees = append(protectedSubtrees, filepath.Clean(subtree))
	}
	lexicalRoot := ""
	if opts.LexicalRoot != "" {
		lexicalRoot = filepath.Clean(opts.LexicalRoot)
	}
	return &RootedFS{
		root:              root,
		realRoot:          filepath.Clean(realRoot),
		lexicalRoot:       lexicalRoot,
		allowedRealPath:   opts.AllowedRealPath,
		forbidden:         opts.Forbidden,
		protectedRoots:    protected,
		protectedSubtrees: protectedSubtrees,
	}
}

// OpenRootedFS opens realRoot and wraps it as a RootedFS.
func OpenRootedFS(realRoot string, opts RootedFSOptions) (*RootedFS, error) {
	root, err := os.OpenRoot(realRoot)
	if err != nil {
		return nil, err
	}
	return NewRootedFS(root, realRoot, opts), nil
}

// OpenOwnerRootedFS opens the repository root for owner operations. Internal
// storage is denied except for the recycle bin, which permanent deletion and
// soft deletion need to access.
func OpenOwnerRootedFS(repoRoot string) (*RootedFS, error) {
	absRepoRoot, err := CanonicalRepoRoot(repoRoot)
	if err != nil {
		return nil, err
	}
	realRepoRoot, err := RealRepoRoot(absRepoRoot)
	if err != nil {
		return nil, err
	}

	reserveRealRoot := filepath.Join(realRepoRoot, CloudReserveDirName)
	if resolved, evalErr := filepath.EvalSymlinks(filepath.Join(absRepoRoot, CloudReserveDirName)); evalErr == nil {
		reserveRealRoot = filepath.Clean(resolved)
	}
	binRealRoot := filepath.Join(reserveRealRoot, CloudDeleteDirName)
	if resolved, evalErr := filepath.EvalSymlinks(RecycleBinPath(absRepoRoot)); evalErr == nil {
		binRealRoot = filepath.Clean(resolved)
	}

	allowed := func(realPath string) bool {
		realPath = filepath.Clean(realPath)
		if !isRelativePathWithinRoot(realRepoRoot, realPath) {
			return false
		}
		relative, err := filepath.Rel(realRepoRoot, realPath)
		if err != nil {
			return false
		}
		slashRelative := "/" + filepath.ToSlash(relative)
		if containsProtectedComponent(slashRelative) && !isRecycleBinRel(relative) {
			return false
		}
		return true
	}

	root, err := os.OpenRoot(realRepoRoot)
	if err != nil {
		return nil, err
	}
	return NewRootedFS(root, realRepoRoot, RootedFSOptions{
		AllowedRealPath:   allowed,
		LexicalRoot:       absRepoRoot,
		ProtectedRoots:    []string{realRepoRoot, reserveRealRoot, binRealRoot},
		ProtectedSubtrees: []string{reserveRealRoot, binRealRoot},
	}), nil
}

func containsProtectedComponent(slashPath string) bool {
	for _, part := range strings.Split(slashPath, "/") {
		if part == CloudReserveDirName || part == CloudDeleteDirName {
			return true
		}
	}
	return false
}

func isProtectedEntryName(name string) bool {
	return name == CloudReserveDirName || name == CloudDeleteDirName
}

// Close closes the underlying rooted directory.
func (r *RootedFS) Close() error {
	if r == nil || r.root == nil {
		return nil
	}
	return r.root.Close()
}

// RealRoot returns the cleaned real root directory.
func (r *RootedFS) RealRoot() string {
	return r.realRoot
}

// ActualPath returns the absolute real path for a root-relative path.
func (r *RootedFS) ActualPath(relative string) string {
	return filepath.Join(r.realRoot, filepath.FromSlash(relative))
}

// FS returns an fs.FS rooted at the open directory.
func (r *RootedFS) FS() fs.FS {
	return r.root.FS()
}

// ErrPolicy identifies a rooted filesystem policy denial (for example an
// escaping symlink, a protected path, or a protected source tree) as opposed
// to an ordinary filesystem/I/O failure. Callers can check errors.Is(err,
// ErrPolicy) while retaining the original error text and any wrapped
// operation-specific sentinel such as ErrShareForbidden.
var ErrPolicy = errors.New("rooted filesystem policy violation")

type policyError struct {
	err error
}

func (e *policyError) Error() string {
	return e.err.Error()
}

func (e *policyError) Unwrap() []error {
	return []error{ErrPolicy, e.err}
}

func (r *RootedFS) errorf(format string, args ...any) error {
	var err error
	if r.forbidden != nil {
		err = r.forbidden(format, args...)
	} else {
		err = fmt.Errorf(format, args...)
	}
	return &policyError{err: err}
}

func (r *RootedFS) isAllowedReal(realPath string) bool {
	realPath = filepath.Clean(realPath)
	if !isRelativePathWithinRoot(r.realRoot, realPath) {
		return false
	}
	if r.allowedRealPath != nil && !r.allowedRealPath(realPath) {
		return false
	}
	return true
}

func (r *RootedFS) isProtectedRoot(realPath string) bool {
	_, ok := r.protectedRoots[filepath.Clean(realPath)]
	return ok
}

// validateDeleteSource rejects deleting the root itself or a protected internal
// root while still allowing descendants such as recycle-bin children.
func (r *RootedFS) validateDeleteSource(relative string) error {
	clean := path.Clean(relative)
	if clean == "." || clean == "/" || clean == ".." || strings.HasPrefix(clean, "../") {
		return r.errorf("cannot delete the repository root")
	}
	slash := filepath.ToSlash(clean)
	if slash == CloudReserveDirName || slash == CloudReserveDirName+"/"+CloudDeleteDirName {
		return r.errorf("cannot delete protected internal directory")
	}
	if r.isProtectedRoot(filepath.Clean(r.ActualPath(clean))) {
		return r.errorf("cannot delete protected root")
	}
	return nil
}

// RelativeFromReal converts a validated real path to the slash-separated path
// expected by os.Root. Following an internal absolute symlink is supported by
// operating on its already-resolved target, which also preserves Go os.Root's
// refusal to traverse absolute symlinks.
func (r *RootedFS) RelativeFromReal(realPath string) (string, error) {
	realPath = filepath.Clean(realPath)
	relative, err := filepath.Rel(r.realRoot, realPath)
	if err != nil || filepath.IsAbs(relative) || relative == ".." || strings.HasPrefix(relative, ".."+string(filepath.Separator)) {
		return "", r.errorf("path resolves outside the allowed root")
	}
	if !r.isAllowedReal(realPath) {
		return "", r.errorf("path resolves to internal storage or outside the allowed root")
	}
	return filepath.ToSlash(filepath.Clean(relative)), nil
}

// NoFollowRelative resolves symlinked parent directories while keeping the
// final component intact. Rename, move, and delete therefore operate on an
// internal symlink entry itself instead of unexpectedly modifying its target.
func (r *RootedFS) NoFollowRelative(relative string) (string, error) {
	relative = path.Clean(relative)
	if relative == "." || relative == "" {
		return ".", nil
	}
	parent := path.Dir(relative)
	base := path.Base(relative)
	if base == "." || base == ".." || base == "/" || base == "" {
		return "", r.errorf("invalid path")
	}
	realParent := r.realRoot
	if parent != "." {
		var err error
		realParent, err = filepath.EvalSymlinks(filepath.Join(r.realRoot, filepath.FromSlash(parent)))
		if err != nil {
			if os.IsNotExist(err) {
				return "", err
			}
			return "", r.errorf("source parent cannot be resolved safely")
		}
	}
	if !r.isAllowedReal(realParent) {
		return "", r.errorf("source parent resolves outside the allowed root")
	}
	parentRel, err := r.RelativeFromReal(realParent)
	if err != nil {
		return "", err
	}
	return joinRootRelative(parentRel, base), nil
}

// ResolveLexicalPath converts a lexical absolute path inside LexicalRoot into
// a root-relative path. When followFinal is true the final component is
// resolved too, and missing paths are resolved through their nearest existing
// ancestor while dangling symlinks are rejected. When followFinal is false
// only parent symlinks are resolved and the final component is preserved.
func (r *RootedFS) ResolveLexicalPath(absPath string, followFinal bool, allowMissing bool) (string, error) {
	if r.lexicalRoot == "" {
		return "", fmt.Errorf("rooted filesystem has no lexical root")
	}
	if !filepath.IsAbs(absPath) {
		return "", r.errorf("path must be absolute")
	}
	absPath = filepath.Clean(absPath)
	rel, err := filepath.Rel(r.lexicalRoot, absPath)
	if err != nil || filepath.IsAbs(rel) || rel == ".." || strings.HasPrefix(rel, ".."+string(filepath.Separator)) {
		return "", r.errorf("path is outside the allowed root")
	}
	rel = filepath.ToSlash(rel)
	if !followFinal {
		if rel == "." {
			return ".", nil
		}
		parent := path.Dir(rel)
		base := path.Base(rel)
		if base == "." || base == ".." || base == "/" || base == "" {
			return "", r.errorf("invalid path")
		}
		realParent := r.realRoot
		if parent != "." {
			lexicalParent := filepath.Join(r.lexicalRoot, filepath.FromSlash(parent))
			resolved, evalErr := filepath.EvalSymlinks(lexicalParent)
			if evalErr != nil {
				if os.IsNotExist(evalErr) {
					return "", evalErr
				}
				return "", r.errorf("source parent cannot be resolved safely")
			}
			realParent = filepath.Clean(resolved)
		}
		if !r.isAllowedReal(realParent) {
			return "", r.errorf("source parent resolves outside the allowed root")
		}
		parentRel, relErr := r.RelativeFromReal(realParent)
		if relErr != nil {
			return "", relErr
		}
		return joinRootRelative(parentRel, base), nil
	}

	if _, statErr := os.Stat(absPath); statErr == nil {
		realTarget, evalErr := filepath.EvalSymlinks(absPath)
		if evalErr != nil {
			return "", evalErr
		}
		return r.RelativeFromReal(filepath.Clean(realTarget))
	} else if !os.IsNotExist(statErr) {
		return "", statErr
	}

	// A dangling final symlink exists and must never be treated as a new path.
	if _, lstatErr := os.Lstat(absPath); lstatErr == nil {
		return "", r.errorf("dangling symlinks cannot be used as paths")
	} else if !os.IsNotExist(lstatErr) {
		return "", lstatErr
	}
	if !allowMissing {
		return "", os.ErrNotExist
	}

	ancestor := absPath
	for {
		if !isRelativePathWithinRoot(r.lexicalRoot, ancestor) {
			return "", r.errorf("the new path has no existing ancestor inside the allowed root")
		}
		if _, lstatErr := os.Lstat(ancestor); lstatErr == nil {
			realAncestor, evalErr := filepath.EvalSymlinks(ancestor)
			if evalErr != nil {
				return "", r.errorf("the existing ancestor cannot be resolved safely")
			}
			realAncestor = filepath.Clean(realAncestor)
			missingRelative, relErr := filepath.Rel(ancestor, absPath)
			if relErr != nil {
				return "", relErr
			}
			realTarget := filepath.Clean(filepath.Join(realAncestor, missingRelative))
			return r.RelativeFromReal(realTarget)
		} else if !os.IsNotExist(lstatErr) {
			return "", lstatErr
		}
		parent := filepath.Dir(ancestor)
		if parent == ancestor {
			return "", os.ErrNotExist
		}
		ancestor = parent
	}
}

// SafeStat stats relative inside the root. Internal absolute symlinks that
// os.Root rejects are resolved and validated through RelativeFromReal.
func (r *RootedFS) SafeStat(relative string) (os.FileInfo, error) {
	info, err := r.root.Stat(relative)
	if err == nil {
		return info, nil
	}
	resolved, resolveErr := filepath.EvalSymlinks(r.ActualPath(relative))
	if resolveErr != nil {
		return nil, err
	}
	resolvedRel, relErr := r.RelativeFromReal(resolved)
	if relErr != nil {
		return nil, relErr
	}
	return r.root.Stat(resolvedRel)
}

// SafeOpen opens relative inside the root, resolving validated internal
// absolute symlinks when os.Root refuses them.
func (r *RootedFS) SafeOpen(relative string) (*os.File, error) {
	file, err := r.root.Open(relative)
	if err == nil {
		return file, nil
	}
	resolved, resolveErr := filepath.EvalSymlinks(r.ActualPath(relative))
	if resolveErr != nil {
		return nil, err
	}
	resolvedRel, relErr := r.RelativeFromReal(resolved)
	if relErr != nil {
		return nil, relErr
	}
	return r.root.Open(resolvedRel)
}

// Lstat exposes a rooted lstat for callers coordinating trusted root-to-root
// operations such as moving an entry into the recycle bin.
func (r *RootedFS) Lstat(relative string) (os.FileInfo, error) {
	return r.root.Lstat(relative)
}

// MkdirAll creates a directory tree relative to the root.
func (r *RootedFS) MkdirAll(relative string, perm os.FileMode) error {
	return r.root.MkdirAll(relative, perm)
}

// Remove removes a single entry relative to the root.
func (r *RootedFS) Remove(relative string) error {
	return r.root.Remove(relative)
}

// OpenFile opens a rooted file with flags and permissions.
func (r *RootedFS) OpenFile(relative string, flag int, perm os.FileMode) (*os.File, error) {
	return r.root.OpenFile(relative, flag, perm)
}

// Rename renames oldRel to newRel inside the root.
func (r *RootedFS) Rename(oldRel, newRel string) error {
	return r.root.Rename(oldRel, newRel)
}

// ReadDir reads a directory relative to the root.
func (r *RootedFS) ReadDir(relative string) ([]os.DirEntry, error) {
	directory, err := r.root.Open(relative)
	if err != nil {
		return nil, err
	}
	defer directory.Close()
	return directory.ReadDir(-1)
}

// ExistingDestination reports whether relative exists, treating a dangling
// symlink as existing while rejecting symlinks that escape policy.
func (r *RootedFS) ExistingDestination(relative string) (bool, error) {
	info, err := r.root.Lstat(relative)
	if err != nil {
		if os.IsNotExist(err) {
			return false, nil
		}
		return false, err
	}
	if info.Mode()&os.ModeSymlink != 0 {
		realTarget, resolveErr := filepath.EvalSymlinks(r.ActualPath(relative))
		if resolveErr != nil || !r.isAllowedReal(realTarget) {
			return true, r.errorf("destination symlink is outside the allowed root")
		}
	}
	return true, nil
}

// ValidateSourceTree recursively validates that relative and its descendants
// stay within policy, contain no protected internal directories, and contain
// no special files. Symlinks are checked without descending through them so
// internal absolute symlinks remain usable.
func (r *RootedFS) ValidateSourceTree(relative string) error {
	relative = path.Clean(relative)
	for _, part := range strings.Split(relative, "/") {
		if isProtectedEntryName(part) {
			return r.errorf("source tree contains an internal storage directory")
		}
	}
	info, err := r.root.Lstat(relative)
	if err != nil {
		if os.IsNotExist(err) {
			return err
		}
		return r.errorf("source cannot be inspected safely")
	}

	actualPath := r.ActualPath(relative)
	realEntry, err := filepath.EvalSymlinks(actualPath)
	if err != nil {
		return r.errorf("source or symlink cannot be resolved safely")
	}
	realEntry = filepath.Clean(realEntry)
	if !r.isAllowedReal(realEntry) {
		return r.errorf("source tree contains internal storage or an escaped symlink")
	}
	if r.isProtectedRoot(realEntry) {
		return r.errorf("source tree contains a symlink resolving to a protected root")
	}
	for _, subtree := range r.protectedSubtrees {
		if isRelativePathWithinRoot(subtree, realEntry) {
			return r.errorf("source tree contains internal storage or a protected root")
		}
	}

	if info.Mode()&os.ModeSymlink != 0 {
		// Stat the link target without recursively following symlink directories.
		// This rejects external absolute links while retaining internal ones.
		if _, err := r.SafeStat(relative); err != nil {
			return r.errorf("source tree contains an escaped symlink")
		}
		return nil
	}
	if !info.IsDir() {
		if !info.Mode().IsRegular() {
			return r.errorf("source tree contains a special file")
		}
		return nil
	}

	directory, err := r.SafeOpen(relative)
	if err != nil {
		return r.errorf("source directory cannot be opened safely")
	}
	entries, readErr := directory.ReadDir(-1)
	directory.Close()
	if readErr != nil {
		return fmt.Errorf("failed to read source directory: %w", readErr)
	}
	for _, entry := range entries {
		if isProtectedEntryName(entry.Name()) {
			return r.errorf("source tree contains an internal storage directory")
		}
		if err := r.ValidateSourceTree(joinRootRelative(relative, entry.Name())); err != nil {
			return err
		}
	}
	return nil
}

// UniquePath returns desired when free, otherwise adds an incrementing suffix
// using the requested naming style. Lstat is used so dangling symlinks are
// treated as occupied.
func (r *RootedFS) UniquePath(desired string, naming UniqueNaming) (string, error) {
	desired = path.Clean(desired)
	if _, err := r.root.Lstat(desired); os.IsNotExist(err) {
		return desired, nil
	} else if err != nil {
		return "", err
	}

	dir := path.Dir(desired)
	base := path.Base(desired)
	ext := path.Ext(base)
	nameWithoutExt := strings.TrimSuffix(base, ext)
	for i := 1; ; i++ {
		var newName string
		if naming == UniqueCompact {
			newName = fmt.Sprintf("%s(%d)%s", nameWithoutExt, i, ext)
		} else {
			newName = fmt.Sprintf("%s (%d)%s", nameWithoutExt, i, ext)
		}
		candidate := joinRootRelative(dir, newName)
		if _, err := r.root.Lstat(candidate); os.IsNotExist(err) {
			return candidate, nil
		} else if err != nil {
			return "", err
		}
	}
}

// CreateFolder creates name under parentRel, creating missing parent
// directories first.
func (r *RootedFS) CreateFolder(parentRel, name string) error {
	if !IsSafePathComponent(name) || isProtectedEntryName(name) {
		return fmt.Errorf("invalid filename")
	}
	parentRel = path.Clean(parentRel)
	if parentRel == "" {
		parentRel = "."
	}
	if parentRel != "." {
		if err := r.root.MkdirAll(parentRel, 0o755); err != nil {
			return fmt.Errorf("failed to create parent directories: %w", err)
		}
	}
	newRel := joinRootRelative(parentRel, name)
	exists, err := r.ExistingDestination(newRel)
	if err != nil {
		return err
	}
	if exists {
		return fmt.Errorf("folder already exists")
	}
	if err := r.root.Mkdir(newRel, 0o755); err != nil {
		return fmt.Errorf("failed to create folder: %w", err)
	}
	return nil
}

// RenameEntry renames sourceRel to newName in the same directory.
func (r *RootedFS) RenameEntry(sourceRel, newName string) error {
	if !IsSafePathComponent(newName) || isProtectedEntryName(newName) {
		return fmt.Errorf("invalid filename")
	}
	sourceRel = path.Clean(sourceRel)
	if sourceRel == "." || sourceRel == ".." || strings.HasPrefix(sourceRel, "../") || isProtectedEntryName(path.Base(sourceRel)) {
		return fmt.Errorf("cannot rename protected path")
	}
	if _, err := r.root.Lstat(sourceRel); err != nil {
		if os.IsNotExist(err) {
			return fmt.Errorf("Source file does not exist: %s", sourceRel)
		}
		return fmt.Errorf("failed to inspect source file: %w", err)
	}
	newRel := joinRootRelative(path.Dir(sourceRel), newName)
	exists, err := r.ExistingDestination(newRel)
	if err != nil {
		return err
	}
	if exists {
		return fmt.Errorf("File name already exists: %s", newRel)
	}
	if err := r.root.Rename(sourceRel, newRel); err != nil {
		return fmt.Errorf("Failed to rename file: %w", err)
	}
	return nil
}

// JoinRootRelative joins a root-relative parent with a single child name.
func JoinRootRelative(parent, name string) string {
	return joinRootRelative(parent, name)
}

func joinRootRelative(parent, name string) string {
	if parent == "" || parent == "." {
		return name
	}
	return path.Join(parent, name)
}
