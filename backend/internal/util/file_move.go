package util

import (
	"fmt"
	"os"
	"path/filepath"
	"strings"

	"go-file-server/internal/logger"
)

// MoveFiles moves multiple files and/or folders to a destination directory.
// It uses os.Rename for efficient moving within the same filesystem.
// Conflict actions are re-evaluated against the destination at execution time.
// Progress is logged with percentage and file count.
//
// Parameters:
//   - tracker: The progress tracker to use
//   - sources: A list of file/folder paths to move
//   - destDir: The destination directory where items will be moved
//   - opID: Operation ID used for cancellation checks
//   - opts: Conflict resolution options
//
// Returns:
//   - removedBytes: Bytes of destination content deleted by replace actions
//   - error: Any error encountered during the move operation
//
// Example:
//
//	tracker := NewProgressTracker()
//	sources := []string{"/path/to/file1.txt", "/path/to/folder1"}
//	destDir := "/path/to/destination"
//	opts := ConflictOptions{Default: ConflictKeepBoth}
//	removedBytes, err := MoveFiles(tracker, sources, destDir, "op123", opts)
func MoveFiles(tracker *ProgressTracker, sources []string, destDir string, opID string, opts ConflictOptions) (removedBytes int64, err error) {
	if strings.Contains(destDir, "..") {
		return 0, fmt.Errorf("invalid destination directory")
	}
	for _, source := range sources {
		if strings.Contains(source, "..") {
			return 0, fmt.Errorf("invalid source path")
		}
	}
	if strings.Contains(opID, "/") || strings.Contains(opID, "\\") || strings.Contains(opID, "..") {
		return 0, fmt.Errorf("invalid opID")
	}
	destDir = filepath.Clean(destDir)

	type moveItem struct {
		source   string
		baseName string
	}

	cleanDestDir := filepath.Clean(destDir)
	items := make([]moveItem, 0, len(sources))

	logger.L.Debug("counting files to move")

	// Planning pass: validate same-directory moves and count files for progress.
	// Conflict actions are resolved again at execution time.
	for _, source := range sources {
		// Detect if this is a same-directory move
		// We use filepath.Clean to ensure consistent path comparison
		if filepath.Dir(filepath.Clean(source)) == cleanDestDir {
			return 0, fmt.Errorf("cannot move '%s' to the same directory", filepath.Base(source))
		}

		if _, err := os.Stat(source); err != nil {
			return 0, fmt.Errorf("failed to stat source '%s': %w", source, err)
		}

		baseName := filepath.Base(source)
		destPath := filepath.Join(destDir, baseName)
		_, destErr := os.Stat(destPath)
		destExists := destErr == nil

		action := ConflictDefault
		if destExists {
			action = opts.ActionFor(source)
		}
		if !(action == ConflictSkip && destExists) {
			if err := countFiles(source, tracker); err != nil {
				return 0, fmt.Errorf("failed to count files for '%s': %w", source, err)
			}
		}

		items = append(items, moveItem{source: source, baseName: baseName})
	}

	logger.L.Info("starting move operation", "files", tracker.TotalFiles)

	// Ensure destination directory exists
	if err := os.MkdirAll(destDir, 0755); err != nil {
		return 0, fmt.Errorf("failed to create destination directory: %w", err)
	}

	var movedItems []struct{ src, dst string }
	var finalErr error

	defer func() {
		if finalErr != nil {
			logger.L.Warn("move failed halfway, reverting", "items", len(movedItems))
			for i := len(movedItems) - 1; i >= 0; i-- {
				item := movedItems[i]
				if err := os.Rename(item.dst, item.src); err != nil {
					logger.L.Warn("failed to revert move", "source", item.src, "dest", item.dst, "err", err)
				}
			}
		}
	}()

	// Move each source to the destination
	for _, item := range items {
		if IsCanceled(opID) {
			finalErr = fmt.Errorf("operation canceled")
			return removedBytes, finalErr
		}

		sourceInfo, err := os.Stat(item.source)
		if err != nil {
			finalErr = fmt.Errorf("failed to stat source '%s': %w", item.source, err)
			return removedBytes, finalErr
		}
		isDir := sourceInfo.IsDir()

		source := item.source
		destPath := filepath.Join(destDir, item.baseName)
		destInfo, destErr := os.Stat(destPath)
		destExists := destErr == nil

		action := ConflictDefault
		if destExists {
			action = opts.ActionFor(source)
		}
		if action == ConflictSkip && destExists {
			continue
		}

		placedAtNewPath := !destExists
		if action == ConflictReplace {
			removedBytes += removedSizeForReplace(source, destPath)
		}

		nestedReplace := false

		switch action {
		case ConflictKeepBoth:
			uniquePath, err := GetUniqueDestPath(destPath)
			if err != nil {
				finalErr = err
				return removedBytes, finalErr
			}
			destPath = uniquePath
			placedAtNewPath = true
		case ConflictReplace:
			if isDir {
				nestedReplace = true
			} else {
				if err := os.RemoveAll(destPath); err != nil {
					finalErr = fmt.Errorf("failed to remove existing destination '%s': %w", destPath, err)
					return removedBytes, finalErr
				}
			}
		default:
			if !isDir {
				uniquePath, err := GetUniqueDestPath(destPath)
				if err != nil {
					finalErr = err
					return removedBytes, finalErr
				}
				destPath = uniquePath
				placedAtNewPath = true
			} else if destExists && !destInfo.IsDir() {
				// Directory source versus existing file destination: auto-rename.
				uniquePath, err := GetUniqueDestPath(destPath)
				if err != nil {
					finalErr = err
					return removedBytes, finalErr
				}
				destPath = uniquePath
				placedAtNewPath = true
			}
		}

		if isDir {
			if err := moveDirWithMerge(source, destPath, tracker, opID, nestedReplace); err != nil {
				finalErr = fmt.Errorf("failed to move directory '%s': %w", source, err)
				return removedBytes, finalErr
			}
		} else {
			if err := moveFile(source, destPath, tracker); err != nil {
				finalErr = fmt.Errorf("failed to move file '%s': %w", source, err)
				return removedBytes, finalErr
			}
		}

		if placedAtNewPath {
			movedItems = append(movedItems, struct{ src, dst string }{source, destPath})
		}
	}

	// Log final completion
	tracker.FinalLog()

	return removedBytes, nil
}

// countFiles recursively counts the total number of files
func countFiles(path string, tracker *ProgressTracker) error {
	info, err := os.Stat(path)
	if err != nil {
		return err
	}

	if info.IsDir() {
		entries, err := os.ReadDir(path)
		if err != nil {
			return err
		}

		for _, entry := range entries {
			entryPath := filepath.Join(path, entry.Name())
			if err := countFiles(entryPath, tracker); err != nil {
				return err
			}
		}
	} else {
		tracker.TotalFiles++
	}

	return nil
}

// moveFile moves a single file from src to dst
func moveFile(src, dst string, tracker *ProgressTracker) error {
	if strings.Contains(src, "..") || strings.Contains(dst, "..") {
		return fmt.Errorf("invalid path")
	}
	src = filepath.Clean(src)
	dst = filepath.Clean(dst)
	// Perform the actual move using os.Rename
	if err := os.Rename(src, dst); err != nil {
		return fmt.Errorf("failed to rename '%s' to '%s': %w", src, dst, err)
	}

	// Mark file as completed
	tracker.FileCompleted()

	return nil
}

// moveDirWithMerge moves a directory, merging with destination if it exists
func moveDirWithMerge(src, dst string, tracker *ProgressTracker, opID string, nestedReplace bool) error {
	if strings.Contains(src, "..") || strings.Contains(dst, "..") {
		return fmt.Errorf("invalid path")
	}
	src = filepath.Clean(src)
	dst = filepath.Clean(dst)
	if IsCanceled(opID) {
		return fmt.Errorf("operation canceled")
	}

	// Check if destination directory exists
	destInfo, err := os.Stat(dst)
	if err == nil && destInfo.IsDir() {
		// Destination exists and is a directory - merge contents
		return mergeMoveDir(src, dst, tracker, opID, nestedReplace)
	} else if err == nil {
		if nestedReplace {
			if err := os.RemoveAll(dst); err != nil {
				return fmt.Errorf("failed to remove existing destination: %w", err)
			}
		} else {
			// Destination exists but is a file - this is a conflict
			// Auto-rename the destination path
			if d, err := GetUniqueDestPath(dst); err == nil {
				dst = d
			} else {
				return err
			}
		}
	}

	// Destination doesn't exist or we got a unique name - try simple rename first
	if err := os.Rename(src, dst); err == nil {
		// Success! Mark all files as moved
		return markFilesAsMoved(dst, tracker)
	}

	// Rename failed (possibly cross-device), fall back to merge move
	return mergeMoveDir(src, dst, tracker, opID, nestedReplace)
}

// mergeMoveDir recursively moves directory contents, merging with existing destination
func mergeMoveDir(src, dst string, tracker *ProgressTracker, opID string, nestedReplace bool) error {
	if strings.Contains(src, "..") || strings.Contains(dst, "..") {
		return fmt.Errorf("invalid path")
	}
	src = filepath.Clean(src)
	dst = filepath.Clean(dst)
	// Ensure destination directory exists
	srcInfo, err := os.Stat(src)
	if err != nil {
		return fmt.Errorf("failed to stat source directory: %w", err)
	}

	if err := os.MkdirAll(dst, srcInfo.Mode()); err != nil {
		return fmt.Errorf("failed to create destination directory: %w", err)
	}

	// Read all entries in the source directory
	entries, err := os.ReadDir(src)
	if err != nil {
		return fmt.Errorf("failed to read source directory: %w", err)
	}

	// Move each entry
	for _, entry := range entries {
		if IsCanceled(opID) {
			return fmt.Errorf("operation canceled")
		}

		sourcePath := filepath.Join(src, entry.Name())
		destPath := filepath.Join(dst, entry.Name())

		if entry.IsDir() {
			// Recursively move subdirectory with merge
			if err := moveDirWithMerge(sourcePath, destPath, tracker, opID, nestedReplace); err != nil {
				return err
			}
		} else {
			if nestedReplace {
				if _, err := os.Stat(destPath); err == nil {
					if err := os.RemoveAll(destPath); err != nil {
						return fmt.Errorf("failed to remove existing destination '%s': %w", destPath, err)
					}
				}
			} else {
				// Move file with auto-rename if conflict
				if d, err := GetUniqueDestPath(destPath); err == nil {
					destPath = d
				} else {
					return err
				}
			}
			if err := moveFile(sourcePath, destPath, tracker); err != nil {
				return err
			}
		}
	}

	// Remove the now-empty source directory
	if err := os.Remove(src); err != nil {
		logger.L.Warn("failed to remove source directory after merge", "path", src, "err", err)
	}

	return nil
}

// markFilesAsMoved recursively marks all files in a directory as moved
func markFilesAsMoved(path string, tracker *ProgressTracker) error {
	entries, err := os.ReadDir(path)
	if err != nil {
		return err
	}

	for _, entry := range entries {
		entryPath := filepath.Join(path, entry.Name())

		if entry.IsDir() {
			// Recursively mark files in subdirectory
			if err := markFilesAsMoved(entryPath, tracker); err != nil {
				return err
			}
		} else {
			// Mark file as completed
			tracker.FileCompleted()
		}
	}

	return nil
}
