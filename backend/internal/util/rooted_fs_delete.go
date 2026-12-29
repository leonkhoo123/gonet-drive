package util

import (
	"fmt"
	"os"
	"path"
)

// DeleteOptions configures DeletePaths.
type DeleteOptions struct {
	Tracker              *ProgressTracker
	OpID                 string
	Cancelable           bool
	OnDeleted            func(int64)
	OnDeletedRegularOnly bool
	ContinueOnError      bool
	OnSourceError        func(relative string, err error) error
}

// DeletePaths permanently deletes relatives within the root.
func (r *RootedFS) DeletePaths(relatives []string, opts DeleteOptions) error {
	var finalErr error
	for _, relative := range relatives {
		relative = path.Clean(relative)
		if opts.Cancelable && IsCanceled(opts.OpID) {
			finalErr = fmt.Errorf("operation canceled")
			return finalErr
		}
		if err := r.validateDeleteSource(relative); err != nil {
			if !opts.ContinueOnError {
				return err
			}
			if opts.OnSourceError != nil {
				finalErr = opts.OnSourceError(relative, err)
			} else {
				finalErr = err
			}
			continue
		}
		if err := r.removeEntry(relative, opts); err != nil {
			if !opts.ContinueOnError {
				return err
			}
			if opts.OnSourceError != nil {
				finalErr = opts.OnSourceError(relative, err)
			} else {
				finalErr = err
			}
		}
	}
	return finalErr
}

func (r *RootedFS) removeEntry(relative string, opts DeleteOptions) error {
	if opts.Cancelable && IsCanceled(opts.OpID) {
		return fmt.Errorf("operation canceled")
	}
	relative = path.Clean(relative)
	info, err := r.root.Lstat(relative)
	if err != nil {
		if os.IsNotExist(err) {
			return nil
		}
		if opts.Cancelable {
			return err
		}
		return fmt.Errorf("failed to inspect source for deletion: %w", err)
	}
	if info.IsDir() {
		directory, err := r.root.Open(relative)
		if err != nil {
			return err
		}
		entries, readErr := directory.ReadDir(-1)
		directory.Close()
		if readErr != nil {
			return readErr
		}
		for _, entry := range entries {
			if opts.Cancelable && IsCanceled(opts.OpID) {
				return fmt.Errorf("operation canceled")
			}
			if err := r.removeEntry(joinRootRelative(relative, entry.Name()), opts); err != nil {
				return err
			}
		}
		if err := r.root.Remove(relative); err != nil {
			return err
		}
		return nil
	}
	if err := r.root.Remove(relative); err != nil {
		return err
	}
	if opts.OnDeleted != nil && (!opts.OnDeletedRegularOnly || info.Mode().IsRegular()) {
		opts.OnDeleted(info.Size())
	}
	if opts.Tracker != nil {
		opts.Tracker.FileCompleted()
	}
	return nil
}

// RemoveAll recursively removes relative from the root after applying the same
// protected-root validation as DeletePaths.
func (r *RootedFS) RemoveAll(relative string) error {
	relative = path.Clean(relative)
	if err := r.validateDeleteSource(relative); err != nil {
		return err
	}
	return r.removeEntry(relative, DeleteOptions{Cancelable: false})
}
