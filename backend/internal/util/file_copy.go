package util

import (
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"

	"go-file-server/internal/logger"
)

// CopyFiles copies multiple files and/or folders to a destination directory.
// It preserves the directory structure of folders and handles both files and directories.
// Conflict actions are re-evaluated against the destination at execution time.
// Progress is logged with percentage, speed, and estimated time remaining.
//
// Parameters:
//   - tracker: The progress tracker to use
//   - sources: A list of file/folder paths to copy
//   - destDir: The destination directory where items will be copied
//   - opID: Operation ID used for cancellation checks and temp directory naming
//   - opts: Conflict resolution options
//   - onSizeCalculated: Called with estimated copy bytes and removed destination bytes
//
// Returns:
//   - error: Any error encountered during the copy operation
//
// Example:
//
//	tracker := NewProgressTracker()
//	sources := []string{"/path/to/file1.txt", "/path/to/folder1"}
//	destDir := "/path/to/destination"
//	opts := ConflictOptions{Default: ConflictKeepBoth}
//	err := CopyFiles(tracker, sources, destDir, "op123", opts, func(copyBytes, removedBytes int64) error { return nil })
func CopyFiles(tracker *ProgressTracker, sources []string, destDir string, opID string, opts ConflictOptions, onSizeCalculated func(copyBytes, removedBytes int64) error) error {
	if strings.Contains(destDir, "..") {
		return fmt.Errorf("invalid destination directory")
	}
	for _, source := range sources {
		if strings.Contains(source, "..") {
			return fmt.Errorf("invalid source path")
		}
	}
	if strings.Contains(opID, "/") || strings.Contains(opID, "\\") || strings.Contains(opID, "..") {
		return fmt.Errorf("invalid opID")
	}
	destDir = filepath.Clean(destDir)
	// Truncate opID if it's too long
	shortID := opID
	if len(shortID) > 8 {
		shortID = shortID[:8]
	}

	tempDirName := ".file_opt_temp_" + shortID
	tempDir := filepath.Join(destDir, tempDirName)

	// Ensure temp directory exists and is hidden
	if err := os.MkdirAll(tempDir, 0755); err != nil {
		return fmt.Errorf("failed to create temporary directory: %w", err)
	}
	defer os.RemoveAll(tempDir) // Cleanup temp dir after operation

	logger.L.Debug("created copy temp dir", "path", tempDir)

	logger.L.Debug("calculating total size", "opId", shortID)

	type copyItem struct {
		source   string
		baseName string
	}

	cleanDestDir := filepath.Clean(destDir)
	items := make([]copyItem, 0, len(sources))
	var removedBytesEstimate int64

	// Planning pass: validate sources and estimate copy/removed bytes for quota
	// and progress. Conflict actions are resolved again at execution time.
	for _, source := range sources {
		if _, err := os.Stat(source); err != nil {
			return fmt.Errorf("failed to stat source '%s': %w", source, err)
		}

		baseName := filepath.Base(source)
		destPath := filepath.Join(destDir, baseName)
		_, destErr := os.Stat(destPath)
		destExists := destErr == nil

		action := ConflictDefault
		if destExists {
			action = opts.ActionFor(source)
		}

		sameDir := filepath.Dir(filepath.Clean(source)) == cleanDestDir
		if sameDir && action == ConflictReplace {
			action = ConflictKeepBoth
		}

		skip := action == ConflictSkip && destExists
		if !skip {
			if err := calculateSize(source, tracker); err != nil {
				return fmt.Errorf("failed to calculate size for '%s': %w", source, err)
			}
			if action == ConflictReplace {
				removedBytesEstimate += removedSizeForReplace(source, destPath)
			}
		}

		items = append(items, copyItem{source: source, baseName: baseName})
	}

	if onSizeCalculated != nil {
		if err := onSizeCalculated(tracker.TotalBytes, removedBytesEstimate); err != nil {
			return err
		}
	}

	logger.L.Info("starting copy operation", "size", FormatBytes(tracker.TotalBytes), "files", tracker.TotalFiles)

	// Ensure destination directory exists
	if err := os.MkdirAll(destDir, 0755); err != nil {
		return fmt.Errorf("failed to create destination directory: %w", err)
	}

	var copiedPaths []string
	var finalErr error

	defer func() {
		if finalErr != nil {
			logger.L.Warn("copy failed halfway, cleaning up copied items")
			for _, p := range copiedPaths {
				os.RemoveAll(p)
			}
		}
	}()

	for _, item := range items {
		if IsCanceled(opID) {
			finalErr = fmt.Errorf("operation canceled")
			return finalErr
		}

		sourceInfo, err := os.Stat(item.source)
		if err != nil {
			finalErr = fmt.Errorf("failed to stat source '%s': %w", item.source, err)
			return finalErr
		}
		isDir := sourceInfo.IsDir()

		destPath := filepath.Join(destDir, item.baseName)
		destInfo, destErr := os.Stat(destPath)
		destExists := destErr == nil

		action := ConflictDefault
		if destExists {
			action = opts.ActionFor(item.source)
		}
		sameDir := filepath.Dir(filepath.Clean(item.source)) == cleanDestDir
		if sameDir && action == ConflictReplace {
			action = ConflictKeepBoth
		}
		if action == ConflictSkip && destExists {
			continue
		}

		placedAtNewPath := !destExists
		tempPath := filepath.Join(tempDir, item.baseName)

		if isDir {
			if err := copyDir(item.source, tempPath, tracker, opID); err != nil {
				finalErr = fmt.Errorf("failed to copy directory '%s': %w", item.source, err)
				return finalErr
			}
		} else {
			if err := copyFile(item.source, tempPath, tracker, opID); err != nil {
				finalErr = fmt.Errorf("failed to copy file '%s': %w", item.source, err)
				return finalErr
			}
		}

		nestedReplace := false

		switch action {
		case ConflictKeepBoth:
			uniquePath, err := GetUniqueDestPath(destPath)
			if err != nil {
				finalErr = err
				return finalErr
			}
			destPath = uniquePath
			placedAtNewPath = true
		case ConflictReplace:
			if isDir {
				nestedReplace = true
			} else {
				if err := os.RemoveAll(destPath); err != nil {
					finalErr = fmt.Errorf("failed to remove existing destination '%s': %w", destPath, err)
					return finalErr
				}
			}
		default:
			if sameDir || !isDir {
				uniquePath, err := GetUniqueDestPath(destPath)
				if err != nil {
					finalErr = err
					return finalErr
				}
				destPath = uniquePath
				placedAtNewPath = true
			} else if destExists && !destInfo.IsDir() {
				// Directory source versus existing file destination: auto-rename.
				uniquePath, err := GetUniqueDestPath(destPath)
				if err != nil {
					finalErr = err
					return finalErr
				}
				destPath = uniquePath
				placedAtNewPath = true
			}
		}

		if isDir {
			if err := moveDirWithMerge(tempPath, destPath, tracker, "", nestedReplace); err != nil {
				finalErr = fmt.Errorf("failed to move directory from temp: %w", err)
				return finalErr
			}
		} else {
			if err := moveFile(tempPath, destPath, tracker); err != nil {
				finalErr = fmt.Errorf("failed to move file from temp: %w", err)
				return finalErr
			}
		}
		if placedAtNewPath {
			copiedPaths = append(copiedPaths, destPath)
		}
	}

	// Log final completion
	tracker.FinalLog()

	return nil
}

// calculateSize recursively calculates the total size and file count
func calculateSize(path string, tracker *ProgressTracker) error {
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
			if err := calculateSize(entryPath, tracker); err != nil {
				return err
			}
		}
	} else {
		tracker.TotalBytes += info.Size()
		tracker.TotalFiles++
	}

	return nil
}

// copyFile copies a single file from src to dst with progress tracking
// dst should already be a unique path (use GetUniqueDestPath if needed)
func copyFile(src, dst string, tracker *ProgressTracker, opID string) error {
	if strings.Contains(src, "..") || strings.Contains(dst, "..") {
		return fmt.Errorf("invalid path")
	}
	src = filepath.Clean(src)
	dst = filepath.Clean(dst)
	// Open source file
	sourceFile, err := os.Open(src)
	if err != nil {
		return fmt.Errorf("failed to open source file: %w", err)
	}
	defer sourceFile.Close()

	// Get source file info to preserve permissions
	sourceInfo, err := sourceFile.Stat()
	if err != nil {
		return fmt.Errorf("failed to stat source file: %w", err)
	}

	// Create destination file
	destFile, err := os.OpenFile(dst, os.O_WRONLY|os.O_CREATE|os.O_TRUNC, sourceInfo.Mode())
	if err != nil {
		return fmt.Errorf("failed to create destination file: %w", err)
	}
	defer destFile.Close()

	// Copy the contents with progress tracking
	buf := make([]byte, 32*1024) // 32KB buffer
	for {
		if IsCanceled(opID) {
			return fmt.Errorf("operation canceled")
		}
		n, err := sourceFile.Read(buf)
		if n > 0 {
			if _, writeErr := destFile.Write(buf[:n]); writeErr != nil {
				if strings.Contains(writeErr.Error(), "no space left on device") {
					return fmt.Errorf("Cloud storage quota exceeded or disk is full")
				}
				return fmt.Errorf("failed to write to destination file: %w", writeErr)
			}
			tracker.Update(int64(n))
		}
		if err == io.EOF {
			break
		}
		if err != nil {
			return fmt.Errorf("failed to read from source file: %w", err)
		}
	}

	// Sync to ensure data is written to disk
	if err := destFile.Sync(); err != nil {
		return fmt.Errorf("failed to sync destination file: %w", err)
	}

	tracker.FileCompleted()

	return nil
}

// copyDir recursively copies a directory from src to dst with progress tracking
// Merges with existing destination directory if it exists
func copyDir(src, dst string, tracker *ProgressTracker, opID string) error {
	if strings.Contains(src, "..") || strings.Contains(dst, "..") {
		return fmt.Errorf("invalid path")
	}
	src = filepath.Clean(src)
	dst = filepath.Clean(dst)
	// Get source directory info
	sourceInfo, err := os.Stat(src)
	if err != nil {
		return fmt.Errorf("failed to stat source directory: %w", err)
	}

	// Create or merge with destination directory
	if err := os.MkdirAll(dst, sourceInfo.Mode()); err != nil {
		return fmt.Errorf("failed to create destination directory: %w", err)
	}

	// Read all entries in the source directory
	entries, err := os.ReadDir(src)
	if err != nil {
		return fmt.Errorf("failed to read source directory: %w", err)
	}

	// Copy each entry
	for _, entry := range entries {
		if IsCanceled(opID) {
			return fmt.Errorf("operation canceled")
		}

		sourcePath := filepath.Join(src, entry.Name())
		destPath := filepath.Join(dst, entry.Name())

		if entry.IsDir() {
			// Recursively copy subdirectory (will merge if exists)
			if err := copyDir(sourcePath, destPath, tracker, opID); err != nil {
				return err
			}
		} else {
			// Copy file with auto-rename if conflict
			if d, err := GetUniqueDestPath(destPath); err == nil {
				destPath = d
			} else {
				return err
			}
			if err := copyFile(sourcePath, destPath, tracker, opID); err != nil {
				return err
			}
		}
	}

	return nil
}
