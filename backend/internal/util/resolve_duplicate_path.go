package util

import (
	"fmt"
	"os"
	"path/filepath"

	"go-file-server/internal/logger"
)

// ResolveDuplicatePath adds a numeric suffix to a filename if it already exists in the given directory.
func ResolveDuplicatePath(dir, filename string) (string, error) {
	if HasTraversalComponent(dir) || HasTraversalComponent(filename) {
		return "", fmt.Errorf("invalid path")
	}
	cleanDir := filepath.Clean(dir)
	base := filepath.Base(filepath.Clean(filename))
	root, err := os.OpenRoot(cleanDir)
	if err != nil {
		if os.IsNotExist(err) {
			return filepath.Join(dir, base), nil
		}
		return "", err
	}
	fs := NewRootedFS(root, cleanDir, RootedFSOptions{})
	defer fs.Close()

	resolved, err := fs.UniquePath(base, UniqueCompact)
	if err != nil {
		return "", err
	}
	if resolved != base {
		logger.L.Debug("renamed file to resolve duplicate", "name", filepath.Base(resolved))
		return filepath.Join(dir, filepath.FromSlash(resolved)), nil
	}
	return filepath.Join(dir, filepath.FromSlash(resolved)), nil
}

// GetUniqueDestPath generates a unique destination path by adding (1), (2), etc. if file exists
func GetUniqueDestPath(destPath string) (string, error) {
	if HasTraversalComponent(destPath) {
		return "", fmt.Errorf("invalid path")
	}
	destPath = filepath.Clean(destPath)
	dir := filepath.Dir(destPath)
	base := filepath.Base(destPath)
	root, err := os.OpenRoot(dir)
	if err != nil {
		if os.IsNotExist(err) {
			return destPath, nil
		}
		return "", err
	}
	fs := NewRootedFS(root, dir, RootedFSOptions{})
	defer fs.Close()

	resolved, err := fs.UniquePath(base, UniqueSpaced)
	if err != nil {
		return "", err
	}
	return filepath.Join(dir, filepath.FromSlash(resolved)), nil
}
