package util

import (
	"fmt"
	"os"
	"path/filepath"

	"go-file-server/internal/logger"
)

// DeleteFilesPermanent permanently deletes files and folders from the filesystem.
// Progress is tracked by file count.
func DeleteFilesPermanent(tracker *ProgressTracker, sources []string, opID string, onDeleted func(int64)) error {
	absSources, err := absoluteCleanPaths(sources)
	if err != nil {
		return err
	}
	dirs := make([]string, 0, len(absSources))
	for _, source := range absSources {
		dirs = append(dirs, filepath.Dir(source))
	}
	root, err := existingCommonDir(dirs)
	if err != nil {
		return err
	}
	return DeleteFilesPermanentInRepo(root, tracker, absSources, opID, onDeleted)
}

// DeleteFilesPermanentInRepo permanently deletes sources within the repository
// rooted at repoRoot using rooted filesystem primitives.
func DeleteFilesPermanentInRepo(repoRoot string, tracker *ProgressTracker, sources []string, opID string, onDeleted func(int64)) error {
	if tracker == nil {
		tracker = NewProgressTracker()
	}
	fs, err := OpenOwnerRootedFS(repoRoot)
	if err != nil {
		return err
	}
	defer fs.Close()

	logger.L.Debug("counting files to permanently delete")

	var sourceRels []string
	originalByRel := make(map[string]string, len(sources))
	var finalErr error
	for _, source := range sources {
		rel, resolveErr := fs.ResolveLexicalPath(filepath.Clean(source), false, false)
		if resolveErr != nil {
			if os.IsNotExist(resolveErr) {
				continue
			}
			wrapped := fmt.Errorf("failed to permanently delete '%s': %w", source, resolveErr)
			logger.L.Error("failed to permanently delete", "path", source, "err", resolveErr)
			finalErr = wrapped
			continue
		}
		if validateErr := fs.validateDeleteSource(rel); validateErr != nil {
			wrapped := fmt.Errorf("failed to permanently delete '%s': %w", source, validateErr)
			logger.L.Error("failed to permanently delete", "path", source, "err", validateErr)
			finalErr = wrapped
			continue
		}
		sourceRels = append(sourceRels, rel)
		originalByRel[rel] = source
	}

	for _, sourceRel := range sourceRels {
		source := originalByRel[sourceRel]
		files, err := fs.CountFiles(sourceRel)
		if err != nil {
			logger.L.Warn("failed to count files for deletion", "path", source, "err", err)
			continue
		}
		tracker.TotalFiles += files
	}

	logger.L.Info("starting permanent delete operation", "files", tracker.TotalFiles)

	deleteErr := fs.DeletePaths(sourceRels, DeleteOptions{
		Tracker:              tracker,
		OpID:                 opID,
		Cancelable:           true,
		OnDeleted:            onDeleted,
		OnDeletedRegularOnly: false,
		ContinueOnError:      true,
		OnSourceError: func(relative string, err error) error {
			source := originalByRel[relative]
			wrapped := fmt.Errorf("failed to permanently delete '%s': %w", source, err)
			logger.L.Error("failed to permanently delete", "path", source, "err", err)
			return wrapped
		},
	})
	if deleteErr != nil {
		finalErr = deleteErr
	}

	tracker.FinalLog()
	return finalErr
}
