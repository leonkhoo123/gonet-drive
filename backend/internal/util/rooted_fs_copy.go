package util

import (
	"fmt"
	"io"
	"os"
	"path"
	"path/filepath"
	"strings"
)

func (r *RootedFS) measureTree(relative string, visited map[string]bool) (int64, int, error) {
	info, err := r.root.Lstat(relative)
	if err != nil {
		return 0, 0, fmt.Errorf("failed to inspect copy source: %w", err)
	}
	if info.Mode()&os.ModeSymlink != 0 {
		info, err = r.SafeStat(relative)
		if err != nil {
			return 0, 0, r.errorf("copy source symlink escaped the allowed root")
		}
	}
	if !info.IsDir() {
		if !info.Mode().IsRegular() {
			return 0, 0, r.errorf("source tree contains a special file")
		}
		return info.Size(), 1, nil
	}
	realDir, err := filepath.EvalSymlinks(r.ActualPath(relative))
	if err != nil {
		return 0, 0, err
	}
	realDir = filepath.Clean(realDir)
	if visited[realDir] {
		return 0, 0, r.errorf("cyclic internal symlink encountered while copying")
	}
	visited[realDir] = true
	defer delete(visited, realDir)

	dirRel, err := r.RelativeFromReal(realDir)
	if err != nil {
		return 0, 0, err
	}
	directory, err := r.root.Open(dirRel)
	if err != nil {
		return 0, 0, fmt.Errorf("failed to read copy source directory: %w", err)
	}
	entries, readErr := directory.ReadDir(-1)
	directory.Close()
	if readErr != nil {
		return 0, 0, readErr
	}
	var total int64
	var files int
	for _, entry := range entries {
		if isProtectedEntryName(entry.Name()) {
			return 0, 0, r.errorf("copy source contains internal storage")
		}
		size, count, err := r.measureTree(joinRootRelative(dirRel, entry.Name()), visited)
		if err != nil {
			return 0, 0, err
		}
		total += size
		files += count
	}
	return total, files, nil
}

// MeasureSources validates every source tree and returns the total bytes and
// regular-file count.
func (r *RootedFS) MeasureSources(sources []string) (int64, int, error) {
	visited := make(map[string]bool)
	var totalSize int64
	var totalFiles int
	for _, sourceRel := range sources {
		if err := r.ValidateSourceTree(sourceRel); err != nil {
			return 0, 0, err
		}
		size, files, err := r.measureTree(sourceRel, visited)
		if err != nil {
			return 0, 0, err
		}
		totalSize += size
		totalFiles += files
	}
	return totalSize, totalFiles, nil
}

// CountFiles counts regular files beneath relative, following validated
// internal symlinks with cycle detection.
func (r *RootedFS) CountFiles(relative string) (int, error) {
	return r.countFiles(relative, make(map[string]bool))
}

func (r *RootedFS) countFiles(relative string, visited map[string]bool) (int, error) {
	info, err := r.root.Lstat(relative)
	if err != nil {
		return 0, err
	}
	if info.Mode()&os.ModeSymlink != 0 {
		info, err = r.SafeStat(relative)
		if err != nil {
			return 0, err
		}
	}
	if !info.IsDir() {
		return 1, nil
	}
	realDir, err := filepath.EvalSymlinks(r.ActualPath(relative))
	if err != nil {
		return 0, err
	}
	realDir = filepath.Clean(realDir)
	if visited[realDir] {
		return 0, r.errorf("cyclic internal symlink encountered")
	}
	visited[realDir] = true
	defer delete(visited, realDir)
	dirRel, err := r.RelativeFromReal(realDir)
	if err != nil {
		return 0, err
	}
	directory, err := r.root.Open(dirRel)
	if err != nil {
		return 0, err
	}
	entries, readErr := directory.ReadDir(-1)
	directory.Close()
	if readErr != nil {
		return 0, readErr
	}
	total := 0
	for _, entry := range entries {
		count, err := r.countFiles(joinRootRelative(dirRel, entry.Name()), visited)
		if err != nil {
			return 0, err
		}
		total += count
	}
	return total, nil
}

type copyEntryOptions struct {
	tracker *ProgressTracker
	opID    string
	naming  UniqueNaming
}

// CopyOptions configures CopyPaths.
type CopyOptions struct {
	Tracker          *ProgressTracker
	OpID             string
	Naming           UniqueNaming
	OnSizeCalculated func(totalSize int64) error
}

// CopyPaths copies sources into destRel, merging directories and choosing
// unique destination names for conflicts.
func (r *RootedFS) CopyPaths(sources []string, destRel string, opts CopyOptions) error {
	totalSize, _, err := r.MeasureSources(sources)
	if err != nil {
		return err
	}
	if opts.OnSizeCalculated != nil {
		if err := opts.OnSizeCalculated(totalSize); err != nil {
			return err
		}
	}
	destRel = path.Clean(destRel)
	if err := r.root.MkdirAll(destRel, 0o755); err != nil {
		return fmt.Errorf("failed to create destination directory: %w", err)
	}
	for _, sourceRel := range sources {
		if IsCanceled(opts.OpID) {
			return fmt.Errorf("operation canceled")
		}
		desired := joinRootRelative(destRel, path.Base(sourceRel))
		visited := make(map[string]bool)
		if err := r.copyEntry(sourceRel, desired, copyEntryOptions{
			tracker: opts.Tracker,
			opID:    opts.OpID,
			naming:  opts.Naming,
		}, visited); err != nil {
			return err
		}
	}
	return nil
}

func (r *RootedFS) copyEntry(sourceRel, destRel string, opts copyEntryOptions, visited map[string]bool) error {
	if IsCanceled(opts.opID) {
		return fmt.Errorf("operation canceled")
	}
	info, err := r.root.Lstat(sourceRel)
	if err != nil {
		return fmt.Errorf("failed to inspect copy source: %w", err)
	}
	if info.Mode()&os.ModeSymlink != 0 {
		info, err = r.SafeStat(sourceRel)
		if err != nil {
			return r.errorf("copy source symlink escaped the allowed root")
		}
	}
	if info.IsDir() {
		realDir, resolveErr := filepath.EvalSymlinks(r.ActualPath(sourceRel))
		if resolveErr != nil {
			return resolveErr
		}
		realDir = filepath.Clean(realDir)
		if visited[realDir] {
			return r.errorf("cyclic internal symlink encountered while copying")
		}
		visited[realDir] = true
		defer delete(visited, realDir)

		dirRel, relErr := r.RelativeFromReal(realDir)
		if relErr != nil {
			return relErr
		}
		if destInfo, statErr := r.root.Lstat(destRel); statErr == nil {
			if !destInfo.IsDir() {
				destRel, err = r.UniquePath(destRel, opts.naming)
				if err != nil {
					return err
				}
			}
		} else if !os.IsNotExist(statErr) {
			return statErr
		}
		if err := r.root.MkdirAll(destRel, info.Mode().Perm()); err != nil {
			return fmt.Errorf("failed to create copy destination: %w", err)
		}
		directory, err := r.root.Open(dirRel)
		if err != nil {
			return fmt.Errorf("failed to read copy source directory: %w", err)
		}
		entries, readErr := directory.ReadDir(-1)
		directory.Close()
		if readErr != nil {
			return readErr
		}
		for _, entry := range entries {
			if isProtectedEntryName(entry.Name()) {
				return r.errorf("copy source contains internal storage")
			}
			if err := r.copyEntry(joinRootRelative(dirRel, entry.Name()), joinRootRelative(destRel, entry.Name()), opts, visited); err != nil {
				return err
			}
		}
		return nil
	}

	if !info.Mode().IsRegular() {
		return r.errorf("source tree contains a special file")
	}
	destRel, err = r.UniquePath(destRel, opts.naming)
	if err != nil {
		return err
	}
	sourceFile, err := r.root.Open(sourceRel)
	if err != nil {
		if resolved, resolveErr := filepath.EvalSymlinks(r.ActualPath(sourceRel)); resolveErr == nil {
			if resolvedRel, relErr := r.RelativeFromReal(resolved); relErr == nil {
				sourceFile, err = r.root.Open(resolvedRel)
			}
		}
	}
	if err != nil {
		return fmt.Errorf("failed to open copy source: %w", err)
	}
	defer sourceFile.Close()
	sourceInfo, err := sourceFile.Stat()
	if err != nil {
		return err
	}
	destFile, err := r.root.OpenFile(destRel, os.O_WRONLY|os.O_CREATE|os.O_EXCL, sourceInfo.Mode().Perm())
	if err != nil {
		return fmt.Errorf("failed to create copy destination file: %w", err)
	}
	cleanup := func() {
		_ = destFile.Close()
		_ = r.root.Remove(destRel)
	}
	buf := make([]byte, 32*1024)
	for {
		if IsCanceled(opts.opID) {
			cleanup()
			return fmt.Errorf("operation canceled")
		}
		n, readErr := sourceFile.Read(buf)
		if n > 0 {
			if _, writeErr := destFile.Write(buf[:n]); writeErr != nil {
				cleanup()
				if strings.Contains(writeErr.Error(), "no space left on device") {
					return fmt.Errorf("Cloud storage quota exceeded or disk is full")
				}
				return fmt.Errorf("failed to write to destination file: %w", writeErr)
			}
			if opts.tracker != nil {
				opts.tracker.Update(int64(n))
			}
		}
		if readErr == io.EOF {
			break
		}
		if readErr != nil {
			cleanup()
			return fmt.Errorf("failed to read from source file: %w", readErr)
		}
	}
	if err := destFile.Sync(); err != nil {
		cleanup()
		return fmt.Errorf("failed to sync destination file: %w", err)
	}
	if err := destFile.Close(); err != nil {
		_ = r.root.Remove(destRel)
		return err
	}
	if opts.tracker != nil {
		opts.tracker.FileCompleted()
	}
	return nil
}
