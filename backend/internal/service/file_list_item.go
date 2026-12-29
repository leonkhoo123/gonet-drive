package service

import (
	"errors"
	"fmt"
	"go-file-server/internal/httpx"
	"go-file-server/internal/util"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
)

// FileListItem is shared by owner and guest/share directory listings.
// ItemCount is the number of immediate visible entries in a directory, not a
// recursive count. It is nil for files and when the directory cannot be read.
// IsShared is only populated in owner listings.
type FileListItem struct {
	Name            string    `json:"name"`
	Type            string    `json:"type"`
	Size            int64     `json:"size"`
	Modified        time.Time `json:"modified"`
	URL             string    `json:"url"`
	MediaType       string    `json:"media_type"`
	Path            string    `json:"path"`
	ItemCount       *int      `json:"item_count,omitempty"`
	IsShared        *bool     `json:"isShared,omitempty"`
	IntegrityStatus string    `json:"integrity_status,omitempty"`
}

var errInvalidListPath = errors.New("invalid list path")

func isVisibleFileListEntry(name string, showHidden bool) bool {
	if name == util.CloudReserveDirName || name == util.CloudDeleteDirName {
		return false
	}
	return showHidden || !strings.HasPrefix(name, ".")
}

// directoryItemCount returns nil rather than failing the surrounding listing
// when a child directory disappears, is unreadable, or is outside its root.
func directoryItemCount(repoRoot, authorizedRoot, directory string, showHidden, allowRecycleBin bool) *int {
	absRepoRoot, err := util.CanonicalRepoRoot(repoRoot)
	if err != nil {
		return nil
	}
	realRepo, err := util.RealRepoRoot(absRepoRoot)
	if err != nil {
		return nil
	}
	var realRoot string
	if authorizedRoot == "" || authorizedRoot == "." || authorizedRoot == "/" || authorizedRoot == repoRoot || authorizedRoot == absRepoRoot {
		realRoot = realRepo
	} else {
		realRoot, err = evalAbsolutePath(authorizedRoot)
		if err != nil {
			return nil
		}
	}
	realDirectory, err := evalAbsolutePath(directory)
	if err != nil {
		return nil
	}
	if !isPathWithinRoot(realRepo, realRoot) || !isPathWithinRoot(realRoot, realDirectory) {
		return nil
	}

	relative, err := filepath.Rel(realRepo, realDirectory)
	if err != nil {
		return nil
	}
	if allowRecycleBin {
		recycleBinRoot, err := filepath.EvalSymlinks(util.RecycleBinPath(realRepo))
		if err != nil || !isPathWithinRoot(realRepo, recycleBinRoot) || !isPathWithinRoot(recycleBinRoot, realDirectory) {
			return nil
		}
		binRelative, err := filepath.Rel(recycleBinRoot, realDirectory)
		if err != nil || containsProtectedListComponent(binRelative) {
			return nil
		}
	} else if containsProtectedListComponent(relative) {
		return nil
	}

	entries, err := os.ReadDir(realDirectory)
	if err != nil {
		return nil
	}
	count := 0
	for _, entry := range entries {
		if isVisibleFileListEntry(entry.Name(), showHidden) {
			count++
		}
	}
	return &count
}

// resolveListDirectory validates both the lexical and symlink-resolved paths.
// The returned paths are the real requested directory and its authorized root.
func resolveListDirectory(repoRoot, requestedPath, authorizedRoot string, allowRecycleBin bool) (string, string, error) {
	if authorizedRoot == "" {
		authorizedRoot = "/"
	}
	absRepoRoot, err := util.CanonicalRepoRoot(repoRoot)
	if err != nil {
		return "", "", err
	}
	if authorizedRoot == repoRoot || authorizedRoot == absRepoRoot {
		authorizedRoot = "/"
	}

	fullPath, err := util.SanitizeRepoPath(absRepoRoot, requestedPath)
	if err != nil {
		return "", "", fmt.Errorf("%w: %v", errInvalidListPath, err)
	}
	rootPath, err := util.SanitizeRepoPath(absRepoRoot, authorizedRoot)
	if err != nil {
		return "", "", fmt.Errorf("%w: %v", errInvalidListPath, err)
	}
	if !isPathWithinRoot(rootPath, fullPath) {
		return "", "", fmt.Errorf("%w: requested path is outside the authorized directory", util.ErrPathOutsideRoot)
	}

	realRepo, err := util.RealRepoRoot(absRepoRoot)
	if err != nil {
		return "", "", err
	}
	realRoot, err := util.SanitizeRepoPathResolved(absRepoRoot, authorizedRoot)
	if err != nil {
		return "", "", err
	}
	realFullPath, err := util.SanitizeRepoPathResolved(absRepoRoot, requestedPath)
	if err != nil {
		return "", "", err
	}
	if !isPathWithinRoot(realRepo, realRoot) || !isPathWithinRoot(realRoot, realFullPath) {
		return "", "", fmt.Errorf("%w: requested path is outside the authorized directory", util.ErrPathOutsideRoot)
	}
	if !isAllowedListDirectory(realRepo, authorizedRoot, realRoot, allowRecycleBin) ||
		!isAllowedListDirectory(realRepo, requestedPath, realFullPath, allowRecycleBin) {
		return "", "", fmt.Errorf("%w: path is not an authorized directory", util.ErrPathOutsideRoot)
	}

	return realFullPath, realRoot, nil
}

func evalAbsolutePath(filePath string) (string, error) {
	absPath, err := filepath.Abs(filePath)
	if err != nil {
		return "", err
	}
	realPath, err := filepath.EvalSymlinks(absPath)
	if err != nil {
		return "", err
	}
	return filepath.Clean(realPath), nil
}

func isAllowedListDirectory(realRepo, clientPath, resolvedPath string, allowRecycleBin bool) bool {
	relative, err := filepath.Rel(realRepo, resolvedPath)
	if err != nil {
		return false
	}

	// A virtual recycle-bin path must resolve inside the physical bin, even when
	// the requested child is a symlink. Without this check, a bin-rooted share
	// could follow that symlink to another directory in the repository.
	if isVirtualRecycleBinPath(clientPath) {
		if !allowRecycleBin {
			return false
		}
		recycleBinRoot, err := filepath.EvalSymlinks(util.RecycleBinPath(realRepo))
		if err != nil || !isPathWithinRoot(realRepo, recycleBinRoot) {
			return false
		}
		if !isPathWithinRoot(recycleBinRoot, resolvedPath) {
			return false
		}
		binRelative, err := filepath.Rel(recycleBinRoot, resolvedPath)
		return err == nil && !containsProtectedListComponent(binRelative)
	}

	// Ordinary paths cannot access either the physical reserve/bin or a legacy
	// directory that merely uses the recycle-bin name. This also covers symlinks
	// whose resolved target enters an internal directory.
	return !containsProtectedListComponent(clientPath) && !containsProtectedListComponent(relative)
}

func isVirtualRecycleBinPath(path string) bool {
	cleanPath := filepath.ToSlash(filepath.Clean("/" + path))
	return cleanPath == util.RecycleBinVirtualPath || strings.HasPrefix(cleanPath, util.RecycleBinVirtualPath+"/")
}

func containsListPathComponent(path, component string) bool {
	for _, part := range strings.Split(filepath.ToSlash(path), "/") {
		if part == component {
			return true
		}
	}
	return false
}

func containsProtectedListComponent(path string) bool {
	return containsListPathComponent(path, util.CloudReserveDirName) ||
		containsListPathComponent(path, util.CloudDeleteDirName)
}

func isPathWithinRoot(root, target string) bool {
	relative, err := filepath.Rel(root, target)
	if err != nil || filepath.IsAbs(relative) || relative == ".." {
		return false
	}
	return !strings.HasPrefix(relative, ".."+string(filepath.Separator))
}

func abortFileListPathError(c *gin.Context, err error) {
	if errors.Is(err, errInvalidListPath) || errors.Is(err, util.ErrPathOutsideRoot) {
		c.AbortWithStatus(http.StatusForbidden)
		return
	}
	c.AbortWithStatus(http.StatusNotFound)
}

func RespondSharePathError(c *gin.Context, err error) {
	if errors.Is(err, ErrShareForbidden) || errors.Is(err, errInvalidListPath) || errors.Is(err, util.ErrPathOutsideRoot) {
		httpx.Err(c, http.StatusForbidden, "Path traversal detected or unauthorized path")
		return
	}
	if os.IsNotExist(err) {
		httpx.Err(c, http.StatusNotFound, "Share path not found")
		return
	}
	httpx.Err(c, http.StatusBadRequest, "Invalid share file operation")
}

// buildMediaURL percent-encodes each path component independently. In
// particular, literal "%20" and "%2F" in a filename must survive as "%2520"
// and "%252F", while real directory separators remain separators. Query values
// are encoded separately so characters such as '#', '?' and '&' cannot alter
// the request URL.
func buildMediaURL(baseURL, prefix, itemPath, shareID string) string {
	result := fmt.Sprintf("%s%s%s", baseURL, prefix, escapeURLPath(itemPath))
	if shareID != "" {
		result += "?share_id=" + url.QueryEscape(shareID)
	}
	return result
}

func escapeURLPath(urlPath string) string {
	components := strings.Split(filepath.ToSlash(urlPath), "/")
	for i, component := range components {
		if component != "" {
			components[i] = url.PathEscape(component)
		}
	}
	return strings.Join(components, "/")
}
