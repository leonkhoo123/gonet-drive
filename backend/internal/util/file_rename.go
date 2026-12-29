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

	cleanFullPath := filepath.Clean(fullPath)
	parent := filepath.Dir(cleanFullPath)
	base := filepath.Base(cleanFullPath)
	realParent, err := filepath.EvalSymlinks(parent)
	if err != nil {
		if os.IsNotExist(err) {
			return fmt.Errorf("Source file does not exist: %s", fullPath)
		}
		return fmt.Errorf("failed to inspect source file: %w", err)
	}
	root, err := os.OpenRoot(filepath.Clean(realParent))
	if err != nil {
		return fmt.Errorf("failed to inspect source file: %w", err)
	}
	fs := NewRootedFS(root, filepath.Clean(realParent), RootedFSOptions{})
	defer fs.Close()

	if _, err := fs.Lstat(base); err != nil {
		if os.IsNotExist(err) {
			return fmt.Errorf("Source file does not exist: %s", fullPath)
		}
		return fmt.Errorf("failed to inspect source file: %w", err)
	}
	newPath := filepath.Join(parent, newName)
	if exists, err := fs.ExistingDestination(newName); err != nil {
		return fmt.Errorf("failed to inspect destination: %w", err)
	} else if exists {
		return fmt.Errorf("File name already exists: %s", newPath)
	}

	if err := fs.RenameEntry(base, newName); err != nil {
		return err
	}
	return nil
}

// RenameFileInRepo renames a file inside the repository rooted at repoRoot
// using rooted filesystem primitives.
func RenameFileInRepo(repoRoot, fullPath, newName string) error {
	fs, err := OpenOwnerRootedFS(repoRoot)
	if err != nil {
		return err
	}
	defer fs.Close()

	sourceRel, err := fs.ResolveLexicalPath(filepath.Clean(fullPath), false, false)
	if err != nil {
		if os.IsNotExist(err) {
			return fmt.Errorf("Source file does not exist: %s", fullPath)
		}
		return err
	}
	return fs.RenameEntry(sourceRel, newName)
}

// CreateFolderInRepo creates a folder inside the repository rooted at
// repoRoot using rooted filesystem primitives.
func CreateFolderInRepo(repoRoot, dir, folderName string) error {
	fs, err := OpenOwnerRootedFS(repoRoot)
	if err != nil {
		return err
	}
	defer fs.Close()

	parentRel, err := fs.ResolveLexicalPath(filepath.Clean(dir), true, true)
	if err != nil {
		return err
	}
	return fs.CreateFolder(parentRel, folderName)
}
