package util

import (
	"fmt"
	"os"
	"path"
	"path/filepath"
	"strings"

	"go-file-server/internal/logger"
)

// CopyFiles copies multiple files and/or folders to a destination directory.
// It preserves the directory structure of folders and handles both files and directories.
// Progress is logged with percentage, speed, and estimated time remaining.
//
// Parameters:
//   - tracker: The progress tracker to use
//   - sources: A list of file/folder paths to copy
//   - destDir: The destination directory where items will be copied
//
// Returns:
//   - error: Any error encountered during the copy operation
//
// Example:
//
//	tracker := NewProgressTracker()
//	sources := []string{"/path/to/file1.txt", "/path/to/folder1", "/path/to/file2.txt"}
//	destDir := "/path/to/destination"
//	err := CopyFiles(tracker, sources, destDir)
func CopyFiles(tracker *ProgressTracker, sources []string, destDir string, opID string, isSameDir bool, onSizeCalculated func(int64) error) error {
	absSources, err := absoluteCleanPaths(sources)
	if err != nil {
		return err
	}
	absDestDir, err := filepath.Abs(destDir)
	if err != nil {
		return err
	}
	absDestDir = filepath.Clean(absDestDir)
	root, err := defaultCopyMoveRoot(absSources, absDestDir)
	if err != nil {
		return err
	}
	return CopyFilesInRepo(root, tracker, absSources, absDestDir, opID, isSameDir, onSizeCalculated)
}

// CopyFilesInRepo performs CopyFiles inside the repository rooted at
// repoRoot using rooted filesystem primitives.
func CopyFilesInRepo(repoRoot string, tracker *ProgressTracker, sources []string, destDir string, opID string, isSameDir bool, onSizeCalculated func(int64) error) error {
	if HasTraversalComponent(destDir) {
		return fmt.Errorf("invalid destination directory")
	}
	for _, source := range sources {
		if HasTraversalComponent(source) {
			return fmt.Errorf("invalid source path")
		}
	}
	if strings.Contains(opID, "/") || strings.Contains(opID, "\\") || strings.Contains(opID, "..") {
		return fmt.Errorf("invalid opID")
	}
	if tracker == nil {
		tracker = NewProgressTracker()
	}

	fs, err := OpenOwnerRootedFS(repoRoot)
	if err != nil {
		return err
	}
	defer fs.Close()

	destRel, err := fs.ResolveLexicalPath(filepath.Clean(destDir), true, true)
	if err != nil {
		return fmt.Errorf("invalid destination directory: %w", err)
	}

	sourceRels := make([]string, 0, len(sources))
	for _, source := range sources {
		rel, resolveErr := fs.ResolveLexicalPath(filepath.Clean(source), false, false)
		if resolveErr != nil {
			return fmt.Errorf("failed to calculate size for '%s': %w", source, resolveErr)
		}
		sourceRels = append(sourceRels, rel)
	}

	logger.L.Debug("calculating total size", "opId", opID)
	totalBytes, totalFiles, err := fs.MeasureSources(sourceRels)
	if err != nil {
		return fmt.Errorf("failed to calculate size: %w", err)
	}
	tracker.TotalBytes += totalBytes
	tracker.TotalFiles += totalFiles

	// Reject copying a directory into itself or one of its descendants before
	// creating the staging directory inside the destination.
	realDest := fs.ActualPath(destRel)
	for _, sourceRel := range sourceRels {
		info, statErr := fs.SafeStat(sourceRel)
		if statErr != nil || !info.IsDir() {
			continue
		}
		realSource, evalErr := filepath.EvalSymlinks(fs.ActualPath(sourceRel))
		if evalErr != nil {
			continue
		}
		if isRelativePathWithinRoot(realSource, realDest) {
			return fmt.Errorf("cannot copy a directory into itself or one of its descendants")
		}
	}

	if onSizeCalculated != nil {
		if err := onSizeCalculated(tracker.TotalBytes); err != nil {
			return err
		}
	}

	logger.L.Info("starting copy operation", "size", FormatBytes(tracker.TotalBytes), "files", tracker.TotalFiles)

	if err := fs.MkdirAll(destRel, 0o755); err != nil {
		return fmt.Errorf("failed to create destination directory: %w", err)
	}

	shortID := opID
	if len(shortID) > 8 {
		shortID = shortID[:8]
	}
	tempDirName := ".file_opt_temp_" + shortID
	tempRel := JoinRootRelative(destRel, tempDirName)

	if err := fs.MkdirAll(tempRel, 0o755); err != nil {
		return fmt.Errorf("failed to create temporary directory: %w", err)
	}
	defer fs.RemoveAll(tempRel)
	logger.L.Debug("created copy temp dir", "path", fs.ActualPath(tempRel))

	for i, sourceRel := range sourceRels {
		if IsCanceled(opID) {
			return fmt.Errorf("operation canceled")
		}
		baseName := path.Base(sourceRel)
		tempPath := JoinRootRelative(tempRel, baseName)
		visited := make(map[string]bool)
		if err := fs.copyEntry(sourceRel, tempPath, copyEntryOptions{
			tracker: tracker,
			opID:    opID,
			naming:  UniqueSpaced,
		}, visited); err != nil {
			return fmt.Errorf("failed to copy '%s': %w", sources[i], err)
		}
	}

	tempEntries, err := fs.ReadDir(tempRel)
	if err != nil {
		return fmt.Errorf("failed to read temporary directory: %w", err)
	}

	// Journal only the primitive mutations performed during staging→destination
	// finalization so a failure can restore moved entries back into staging
	// without deleting pre-existing destination content (for example when a
	// directory is merged into an existing destination directory).
	journal := &moveJournal{}
	var finalErr error
	defer func() {
		if finalErr != nil {
			logger.L.Warn("copy failed halfway, rolling back finalized items")
			fs.rollbackMoveJournal(journal)
		}
	}()

	moveOpts := moveEntryOptions{
		tracker:                    tracker,
		opID:                       "",
		naming:                     UniqueSpaced,
		dirProgressPerFile:         true,
		fallbackMergeOnRenameError: true,
		ignoreRemoveSourceError:    true,
		journal:                    journal,
	}
	for _, entry := range tempEntries {
		itemName := entry.Name()
		tempPath := JoinRootRelative(tempRel, itemName)
		destPath := JoinRootRelative(destRel, itemName)

		if isSameDir || !entry.IsDir() {
			uniquePath, uniqueErr := fs.UniquePath(destPath, UniqueSpaced)
			if uniqueErr != nil {
				finalErr = uniqueErr
				return finalErr
			}
			destPath = uniquePath
		}

		if _, err := fs.moveEntry(tempPath, destPath, moveOpts); err != nil {
			finalErr = fmt.Errorf("failed to move from temp: %w", err)
			return finalErr
		}
	}

	tracker.FinalLog()
	return nil
}

func absoluteCleanPaths(paths []string) ([]string, error) {
	result := make([]string, len(paths))
	for i, item := range paths {
		abs, err := filepath.Abs(item)
		if err != nil {
			return nil, err
		}
		result[i] = filepath.Clean(abs)
	}
	return result, nil
}

// defaultCopyMoveRoot derives a common rooted directory for the legacy
// exported helpers that do not receive a repository root explicitly.
func defaultCopyMoveRoot(sources []string, destDir string) (string, error) {
	dirs := make([]string, 0, len(sources)+1)
	for _, source := range sources {
		abs, err := filepath.Abs(source)
		if err != nil {
			return "", err
		}
		dirs = append(dirs, filepath.Dir(filepath.Clean(abs)))
	}
	absDest, err := filepath.Abs(destDir)
	if err != nil {
		return "", err
	}
	if len(dirs) == 0 {
		return existingCommonDir([]string{filepath.Clean(absDest)})
	}
	dirs = append(dirs, filepath.Clean(absDest))
	return existingCommonDir(dirs)
}

func existingCommonDir(dirs []string) (string, error) {
	if len(dirs) == 0 {
		return "", fmt.Errorf("no paths provided")
	}
	root := filepath.Clean(dirs[0])
	for _, dir := range dirs[1:] {
		dir = filepath.Clean(dir)
		for {
			rel, err := filepath.Rel(root, dir)
			if err == nil && !filepath.IsAbs(rel) && rel != ".." && !strings.HasPrefix(rel, ".."+string(filepath.Separator)) {
				break
			}
			parent := filepath.Dir(root)
			if parent == root {
				break
			}
			root = parent
		}
	}
	for {
		if info, err := os.Stat(root); err == nil && info.IsDir() {
			return root, nil
		}
		parent := filepath.Dir(root)
		if parent == root {
			return "", fmt.Errorf("failed to determine filesystem root")
		}
		root = parent
	}
}
