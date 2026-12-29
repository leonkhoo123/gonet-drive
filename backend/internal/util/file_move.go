package util

import (
	"fmt"
	"path/filepath"
	"strings"

	"go-file-server/internal/logger"
)

// MoveFiles moves multiple files and/or folders to a destination directory.
// It uses os.Rename for efficient moving within the same filesystem.
// Progress is logged with percentage and file count.
//
// Parameters:
//   - tracker: The progress tracker to use
//   - sources: A list of file/folder paths to move
//   - destDir: The destination directory where items will be moved
//
// Returns:
//   - error: Any error encountered during the move operation
//
// Example:
//
//	tracker := NewProgressTracker()
//	sources := []string{"/path/to/file1.txt", "/path/to/folder1", "/path/to/file2.txt"}
//	destDir := "/path/to/destination"
//	err := MoveFiles(tracker, sources, destDir)
func MoveFiles(tracker *ProgressTracker, sources []string, destDir string, opID string) error {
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
	return MoveFilesInRepo(root, tracker, absSources, absDestDir, opID)
}

// MoveFilesInRepo moves sources into destDir within the repository rooted at
// repoRoot using rooted filesystem primitives.
func MoveFilesInRepo(repoRoot string, tracker *ProgressTracker, sources []string, destDir string, opID string) error {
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
			return fmt.Errorf("failed to count files for '%s': %w", source, resolveErr)
		}
		sourceRels = append(sourceRels, rel)
	}

	logger.L.Debug("counting files to move")
	for i, sourceRel := range sourceRels {
		if err := fs.ValidateSourceTree(sourceRel); err != nil {
			return fmt.Errorf("failed to count files for '%s': %w", sources[i], err)
		}
		files, err := fs.CountFiles(sourceRel)
		if err != nil {
			return fmt.Errorf("failed to count files for '%s': %w", sources[i], err)
		}
		tracker.TotalFiles += files
	}

	logger.L.Info("starting move operation", "files", tracker.TotalFiles)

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
			return fmt.Errorf("cannot move a directory into itself or one of its descendants")
		}
	}

	err = fs.MoveEntries(sourceRels, destRel, MoveOptions{
		Tracker:                    tracker,
		OpID:                       opID,
		Naming:                     UniqueSpaced,
		DirProgressPerFile:         true,
		FallbackMergeOnRenameError: true,
		RollbackOnFailure:          true,
		IgnoreRemoveSourceError:    true,
		SameDirError: func(sourceRel string) error {
			return fmt.Errorf("cannot move '%s' to the same directory", filepath.Base(sourceRel))
		},
	})
	if err != nil {
		return err
	}

	tracker.FinalLog()
	return nil
}
