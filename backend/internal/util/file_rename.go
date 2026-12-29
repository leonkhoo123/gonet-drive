package util

import (
	"fmt"
	"os"
	"path/filepath"
)

// RenameFile renames a file at the given full path to a new name.
// The first argument is the full path of the file to rename.
// The second argument is the new name (not a full path, just the filename).
// The file will be renamed in the same directory.
func RenameFile(fullPath string, newName string) error {
	if containsNullByte(fullPath) || containsNullByte(newName) || HasTraversalComponent(fullPath) {
		return fmt.Errorf("invalid path")
	}
	if !IsSafePathComponent(newName) || newName == CloudReserveDirName || newName == CloudDeleteDirName {
		return fmt.Errorf("invalid filename")
	}

	// Use Lstat so an existing destination symlink, including a dangling one, is
	// never replaced implicitly.
	if _, err := os.Lstat(fullPath); err != nil {
		if os.IsNotExist(err) {
			return fmt.Errorf("Source file does not exist: %s", fullPath)
		}
		return fmt.Errorf("failed to inspect source file: %w", err)
	}

	dir := filepath.Dir(filepath.Clean(fullPath))
	newPath := filepath.Join(dir, newName)
	if _, err := os.Lstat(newPath); err == nil {
		return fmt.Errorf("File name already exists: %s", newPath)
	} else if !os.IsNotExist(err) {
		return fmt.Errorf("failed to inspect destination: %w", err)
	}

	if err := os.Rename(fullPath, newPath); err != nil {
		return fmt.Errorf("Failed to rename file: %w", err)
	}

	return nil
}
