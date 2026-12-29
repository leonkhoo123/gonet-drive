package util

import (
	"fmt"
	"os"
	"path"

	"go-file-server/internal/logger"
)

type moveEntryOptions struct {
	tracker                    *ProgressTracker
	opID                       string
	naming                     UniqueNaming
	dirProgressPerFile         bool
	fallbackMergeOnRenameError bool
	ignoreRemoveSourceError    bool
	journal                    *moveJournal
}

// MoveOptions configures MoveEntries.
type MoveOptions struct {
	Tracker                    *ProgressTracker
	OpID                       string
	Naming                     UniqueNaming
	DirProgressPerFile         bool
	FallbackMergeOnRenameError bool
	RollbackOnFailure          bool
	IgnoreRemoveSourceError    bool
	SameDirError               func(sourceRel string) error
}

type moveUndoKind int

const (
	moveUndoRename moveUndoKind = iota
	moveUndoRemovedDir
	moveUndoCreatedDir
)

type moveUndoEntry struct {
	kind moveUndoKind
	path string
	dest string
	mode os.FileMode
}

// moveJournal records only the primitive mutations performed by this move so
// rollback can undo moved entries without touching pre-existing destination
// directories or content.
type moveJournal struct {
	entries []moveUndoEntry
}

func (j *moveJournal) recordRename(sourceRel, destRel string) {
	if j == nil {
		return
	}
	j.entries = append(j.entries, moveUndoEntry{
		kind: moveUndoRename,
		path: sourceRel,
		dest: destRel,
	})
}

func (j *moveJournal) recordRemovedDir(relative string, mode os.FileMode) {
	if j == nil {
		return
	}
	j.entries = append(j.entries, moveUndoEntry{
		kind: moveUndoRemovedDir,
		path: relative,
		mode: mode,
	})
}

func (j *moveJournal) recordCreatedDir(relative string) {
	if j == nil {
		return
	}
	j.entries = append(j.entries, moveUndoEntry{
		kind: moveUndoCreatedDir,
		path: relative,
	})
}

func (r *RootedFS) rollbackMoveJournal(j *moveJournal) {
	if j == nil {
		return
	}
	for i := len(j.entries) - 1; i >= 0; i-- {
		entry := j.entries[i]
		switch entry.kind {
		case moveUndoCreatedDir:
			if err := r.root.Remove(entry.path); err != nil && !os.IsNotExist(err) {
				logger.L.Warn("failed to remove move rollback directory", "path", entry.path, "err", err)
			}
		case moveUndoRemovedDir:
			if err := r.root.MkdirAll(entry.path, entry.mode); err != nil {
				logger.L.Warn("failed to recreate move rollback directory", "path", entry.path, "err", err)
			}
		case moveUndoRename:
			parent := path.Dir(entry.path)
			if parent != "." && parent != "/" {
				if err := r.root.MkdirAll(parent, 0o755); err != nil {
					logger.L.Warn("failed to recreate move rollback parent", "path", parent, "err", err)
				}
			}
			if err := r.root.Rename(entry.dest, entry.path); err != nil {
				logger.L.Warn("failed to revert move", "source", entry.path, "dest", entry.dest, "err", err)
			}
		}
	}
}

// MoveEntries moves sources into destRel, supporting directory merge,
// cancellation, progress callbacks, and optional rollback.
func (r *RootedFS) MoveEntries(sources []string, destRel string, opts MoveOptions) (finalErr error) {
	destRel = path.Clean(destRel)
	if err := r.root.MkdirAll(destRel, 0o755); err != nil {
		return fmt.Errorf("failed to create destination directory: %w", err)
	}
	var journal *moveJournal
	if opts.RollbackOnFailure {
		journal = &moveJournal{}
	}
	entryOpts := moveEntryOptions{
		tracker:                    opts.Tracker,
		opID:                       opts.OpID,
		naming:                     opts.Naming,
		dirProgressPerFile:         opts.DirProgressPerFile,
		fallbackMergeOnRenameError: opts.FallbackMergeOnRenameError,
		ignoreRemoveSourceError:    opts.IgnoreRemoveSourceError,
		journal:                    journal,
	}
	defer func() {
		if finalErr != nil && opts.RollbackOnFailure {
			r.rollbackMoveJournal(journal)
		}
	}()

	for _, sourceRel := range sources {
		if IsCanceled(opts.OpID) {
			finalErr = fmt.Errorf("operation canceled")
			return finalErr
		}
		sourceRel = path.Clean(sourceRel)
		if path.Dir(sourceRel) == destRel {
			if opts.SameDirError != nil {
				finalErr = opts.SameDirError(sourceRel)
			} else {
				finalErr = fmt.Errorf("cannot move items to the same directory")
			}
			return finalErr
		}
		desired := joinRootRelative(destRel, path.Base(sourceRel))
		if _, err := r.moveEntry(sourceRel, desired, entryOpts); err != nil {
			finalErr = err
			return finalErr
		}
	}
	return nil
}

func (r *RootedFS) moveEntry(sourceRel, destRel string, opts moveEntryOptions) (string, error) {
	if IsCanceled(opts.opID) {
		return "", fmt.Errorf("operation canceled")
	}
	info, err := r.root.Lstat(sourceRel)
	if err != nil {
		return "", fmt.Errorf("failed to inspect move source: %w", err)
	}
	if info.IsDir() {
		if destInfo, statErr := r.root.Lstat(destRel); statErr == nil {
			if destInfo.IsDir() {
				return destRel, r.mergeDirectories(sourceRel, destRel, opts)
			}
			destRel, err = r.UniquePath(destRel, opts.naming)
			if err != nil {
				return "", err
			}
		} else if !os.IsNotExist(statErr) {
			return "", statErr
		}
		if err := r.root.Rename(sourceRel, destRel); err == nil {
			opts.journal.recordRename(sourceRel, destRel)
			if opts.tracker != nil {
				if opts.dirProgressPerFile {
					if err := r.markFilesMoved(destRel, opts.tracker); err != nil {
						return destRel, err
					}
				} else {
					opts.tracker.FileCompleted()
				}
			}
			return destRel, nil
		} else if !opts.fallbackMergeOnRenameError {
			return "", fmt.Errorf("failed to move directory: %w", err)
		}
		return destRel, r.mergeDirectories(sourceRel, destRel, opts)
	}

	destRel, err = r.UniquePath(destRel, opts.naming)
	if err != nil {
		return "", err
	}
	if err := r.root.Rename(sourceRel, destRel); err != nil {
		return "", fmt.Errorf("failed to move source: %w", err)
	}
	opts.journal.recordRename(sourceRel, destRel)
	if opts.tracker != nil {
		opts.tracker.FileCompleted()
	}
	return destRel, nil
}

func (r *RootedFS) mergeDirectories(sourceRel, destRel string, opts moveEntryOptions) error {
	sourceInfo, err := r.root.Lstat(sourceRel)
	if err != nil {
		return fmt.Errorf("failed to inspect move source: %w", err)
	}
	destMissing := false
	if _, statErr := r.root.Lstat(destRel); os.IsNotExist(statErr) {
		destMissing = true
	} else if statErr != nil {
		return fmt.Errorf("failed to inspect move destination: %w", statErr)
	}
	if err := r.root.MkdirAll(destRel, sourceInfo.Mode().Perm()); err != nil {
		return fmt.Errorf("failed to create destination directory: %w", err)
	}
	if destMissing {
		opts.journal.recordCreatedDir(destRel)
	}
	directory, err := r.root.Open(sourceRel)
	if err != nil {
		return err
	}
	entries, readErr := directory.ReadDir(-1)
	directory.Close()
	if readErr != nil {
		return readErr
	}
	for _, entry := range entries {
		if opts.opID != "" && IsCanceled(opts.opID) {
			return fmt.Errorf("operation canceled")
		}
		if isProtectedEntryName(entry.Name()) {
			return r.errorf("move source contains internal storage")
		}
		if _, err := r.moveEntry(joinRootRelative(sourceRel, entry.Name()), joinRootRelative(destRel, entry.Name()), opts); err != nil {
			return err
		}
	}
	if err := r.root.Remove(sourceRel); err != nil {
		if opts.ignoreRemoveSourceError {
			logger.L.Warn("failed to remove source directory after merge", "path", sourceRel, "err", err)
			return nil
		}
		return err
	}
	opts.journal.recordRemovedDir(sourceRel, sourceInfo.Mode().Perm())
	return nil
}

func (r *RootedFS) markFilesMoved(relative string, tracker *ProgressTracker) error {
	entries, err := r.ReadDir(relative)
	if err != nil {
		return err
	}
	for _, entry := range entries {
		child := joinRootRelative(relative, entry.Name())
		if entry.IsDir() {
			if err := r.markFilesMoved(child, tracker); err != nil {
				return err
			}
		} else {
			tracker.FileCompleted()
		}
	}
	return nil
}
