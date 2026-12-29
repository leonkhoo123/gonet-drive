package service

import (
	"fmt"
	"io"
	"os"
	"path"
	"path/filepath"
	"strings"

	"go-file-server/internal/util"
)

// rootRelativeFromReal converts a validated real path to the slash-separated
// path expected by os.Root. Following an internal absolute symlink is supported
// by operating on its already-resolved target, which also preserves Go os.Root's
// refusal to traverse absolute symlinks.
func rootRelativeFromReal(scope *resolvedShareScope, realPath string) (string, error) {
	relative, err := filepath.Rel(scope.authorizedRealRoot, realPath)
	if err != nil || filepath.IsAbs(relative) || relative == ".." || strings.HasPrefix(relative, ".."+string(filepath.Separator)) {
		return "", shareForbidden("path resolves outside the authorized share")
	}
	relative = filepath.ToSlash(filepath.Clean(relative))
	if !scope.allowedRealPath(realPath) {
		return "", shareForbidden("path resolves to internal storage or outside the authorized share")
	}
	return relative, nil
}

func shareTargetOperationRel(scope *resolvedShareScope, target *SharePath) (string, error) {
	return rootRelativeFromReal(scope, target.RealPath)
}

// shareNoFollowOperationRel resolves symlinked parent directories while keeping
// the final component intact. Rename, move, and delete therefore operate on an
// internal symlink entry itself instead of unexpectedly modifying its target.
func shareNoFollowOperationRel(scope *resolvedShareScope, relative string) (string, error) {
	relative = path.Clean(relative)
	if relative == "." || relative == "" {
		return ".", nil
	}
	parent := path.Dir(relative)
	base := path.Base(relative)
	realParent := scope.authorizedRealRoot
	if parent != "." {
		var err error
		realParent, err = filepath.EvalSymlinks(filepath.Join(scope.authorizedRealRoot, filepath.FromSlash(parent)))
		if err != nil {
			return "", shareForbidden("source parent cannot be resolved safely")
		}
	}
	if !scope.allowedRealPath(realParent) {
		return "", shareForbidden("source parent resolves outside the authorized share")
	}
	parentRel, err := rootRelativeFromReal(scope, realParent)
	if err != nil {
		return "", err
	}
	return joinRootRelative(parentRel, base), nil
}

func rootActualPath(scope *resolvedShareScope, relative string) string {
	return filepath.Join(scope.authorizedRealRoot, filepath.FromSlash(relative))
}

func safeRootStat(scope *resolvedShareScope, root *os.Root, relative string) (os.FileInfo, error) {
	info, err := root.Stat(relative)
	if err == nil {
		return info, nil
	}
	// os.Root intentionally rejects absolute symlinks. If such a link has already
	// been validated as internal, resolve it and reopen its target relative to the
	// rooted directory so the operation still stays inside os.Root.
	resolved, resolveErr := filepath.EvalSymlinks(rootActualPath(scope, relative))
	if resolveErr != nil {
		return nil, err
	}
	resolvedRel, relErr := rootRelativeFromReal(scope, resolved)
	if relErr != nil {
		return nil, relErr
	}
	return root.Stat(resolvedRel)
}

func safeRootOpen(scope *resolvedShareScope, root *os.Root, relative string) (*os.File, error) {
	file, err := root.Open(relative)
	if err == nil {
		return file, nil
	}
	resolved, resolveErr := filepath.EvalSymlinks(rootActualPath(scope, relative))
	if resolveErr != nil {
		return nil, err
	}
	resolvedRel, relErr := rootRelativeFromReal(scope, resolved)
	if relErr != nil {
		return nil, relErr
	}
	return root.Open(resolvedRel)
}

func existingRootedDestination(scope *resolvedShareScope, root *os.Root, relative string) (bool, error) {
	info, err := root.Lstat(relative)
	if err != nil {
		if os.IsNotExist(err) {
			return false, nil
		}
		return false, err
	}
	if info.Mode()&os.ModeSymlink != 0 {
		realTarget, resolveErr := filepath.EvalSymlinks(rootActualPath(scope, relative))
		if resolveErr != nil || !scope.allowedRealPath(realTarget) {
			return true, shareForbidden("destination symlink is outside the authorized share")
		}
	}
	return true, nil
}

func validateRootedSourceTree(scope *resolvedShareScope, root *os.Root, relative string) error {
	info, err := root.Lstat(relative)
	if err != nil {
		if os.IsNotExist(err) {
			return err
		}
		return shareForbidden("source cannot be inspected safely")
	}

	actualPath := rootActualPath(scope, relative)
	realEntry, err := filepath.EvalSymlinks(actualPath)
	if err != nil {
		return shareForbidden("source or symlink cannot be resolved safely")
	}
	if !scope.allowedRealPath(realEntry) {
		return shareForbidden("source tree contains internal storage or an escaped symlink")
	}
	if realEntry == scope.authorizedRealRoot || realEntry == scope.realRepoRoot || realEntry == scope.reserveRealRoot || realEntry == scope.binRealRoot {
		return shareForbidden("source tree contains a symlink resolving to a protected root")
	}

	if info.Mode()&os.ModeSymlink != 0 {
		// Stat the link target without recursively following symlink directories.
		// This rejects external absolute links while retaining internal ones.
		if _, err := safeRootStat(scope, root, relative); err != nil {
			return shareForbidden("source tree contains an escaped symlink")
		}
		return nil
	}
	if !info.IsDir() {
		if !info.Mode().IsRegular() {
			return shareForbidden("source tree contains a special file")
		}
		return nil
	}

	directory, err := safeRootOpen(scope, root, relative)
	if err != nil {
		return shareForbidden("source directory cannot be opened safely")
	}
	defer directory.Close()
	entries, err := directory.ReadDir(-1)
	if err != nil {
		return fmt.Errorf("failed to read source directory: %w", err)
	}
	for _, entry := range entries {
		if entry.Name() == util.CloudReserveDirName || entry.Name() == util.CloudDeleteDirName {
			return shareForbidden("source tree contains an internal storage directory")
		}
		childRel := joinRootRelative(relative, entry.Name())
		if err := validateRootedSourceTree(scope, root, childRel); err != nil {
			return err
		}
	}
	return nil
}

func deleteRootedPaths(root *os.Root, relatives []string, tracker *util.ProgressTracker, onDeleted func(int64)) error {
	for _, relative := range relatives {
		if err := removeRootedEntry(root, relative, tracker, onDeleted); err != nil {
			return err
		}
	}
	return nil
}

func removeRootedEntry(root *os.Root, relative string, tracker *util.ProgressTracker, onDeleted func(int64)) error {
	info, err := root.Lstat(relative)
	if err != nil {
		if os.IsNotExist(err) {
			return nil
		}
		return fmt.Errorf("failed to inspect source for deletion: %w", err)
	}
	if info.IsDir() {
		directory, err := root.Open(relative)
		if err != nil {
			return err
		}
		entries, readErr := directory.ReadDir(-1)
		directory.Close()
		if readErr != nil {
			return readErr
		}
		for _, entry := range entries {
			if err := removeRootedEntry(root, joinRootRelative(relative, entry.Name()), tracker, onDeleted); err != nil {
				return err
			}
		}
		if err := root.Remove(relative); err != nil {
			return err
		}
		return nil
	}
	if err := root.Remove(relative); err != nil {
		return err
	}
	if onDeleted != nil && info.Mode().IsRegular() {
		onDeleted(info.Size())
	}
	if tracker != nil {
		tracker.FileCompleted()
	}
	return nil
}

func softDeleteSharePaths(scope *resolvedShareScope, relatives []string, tracker *util.ProgressTracker) error {
	repoRoot, err := os.OpenRoot(scope.realRepoRoot)
	if err != nil {
		return shareForbidden("failed to open the repository root safely")
	}
	defer repoRoot.Close()
	binRel := util.CloudReserveDirName + "/" + util.CloudDeleteDirName
	if err := repoRoot.MkdirAll(binRel, 0o755); err != nil {
		return fmt.Errorf("failed to create recycle bin: %w", err)
	}

	for _, sourceRel := range relatives {
		operationRel, err := shareNoFollowOperationRel(scope, sourceRel)
		if err != nil {
			return err
		}
		actualSource := filepath.Join(scope.authorizedRealRoot, filepath.FromSlash(operationRel))
		sourceRepoRel, err := filepath.Rel(scope.realRepoRoot, actualSource)
		if err != nil || sourceRepoRel == "." {
			return shareForbidden("source resolves to the repository root")
		}
		sourceRepoRel = filepath.ToSlash(sourceRepoRel)
		if _, err := repoRoot.Lstat(sourceRepoRel); err != nil {
			if os.IsNotExist(err) {
				continue
			}
			return fmt.Errorf("failed to inspect source for deletion: %w", err)
		}

		base := path.Base(sourceRepoRel)
		destRel := joinRootRelative(binRel, base)
		if _, err := repoRoot.Lstat(destRel); err == nil {
			destRel, err = uniqueRootPath(repoRoot, destRel)
			if err != nil {
				return err
			}
		} else if !os.IsNotExist(err) {
			return err
		}
		if err := repoRoot.Rename(sourceRepoRel, destRel); err != nil {
			return fmt.Errorf("failed to move source to recycle bin: %w", err)
		}
		if tracker != nil {
			tracker.FileCompleted()
		}
	}
	return nil
}

func copyRootedPaths(scope *resolvedShareScope, root *os.Root, sources []string, destRel string, tracker *util.ProgressTracker, opID string, onSizeCalculated func(int64) error) error {
	visited := make(map[string]bool)
	var totalSize int64
	for _, sourceRel := range sources {
		size, err := rootedCopySize(scope, root, sourceRel, visited)
		if err != nil {
			return err
		}
		totalSize += size
	}
	if onSizeCalculated != nil {
		if err := onSizeCalculated(totalSize); err != nil {
			return err
		}
	}
	if err := root.MkdirAll(destRel, 0o755); err != nil {
		return fmt.Errorf("failed to create destination directory: %w", err)
	}
	for _, sourceRel := range sources {
		if util.IsCanceled(opID) {
			return fmt.Errorf("operation canceled")
		}
		desired := joinRootRelative(destRel, path.Base(sourceRel))
		if err := copyRootedEntry(scope, root, sourceRel, desired, tracker, opID, visited); err != nil {
			return err
		}
	}
	return nil
}

func rootedCopySize(scope *resolvedShareScope, root *os.Root, sourceRel string, visited map[string]bool) (int64, error) {
	info, err := root.Lstat(sourceRel)
	if err != nil {
		return 0, fmt.Errorf("failed to inspect copy source: %w", err)
	}
	if info.Mode()&os.ModeSymlink != 0 {
		info, err = safeRootStat(scope, root, sourceRel)
		if err != nil {
			return 0, shareForbidden("copy source symlink escaped the authorized share")
		}
	}
	if !info.IsDir() {
		return info.Size(), nil
	}
	realDir, err := filepath.EvalSymlinks(rootActualPath(scope, sourceRel))
	if err != nil {
		return 0, err
	}
	if visited[realDir] {
		return 0, shareForbidden("cyclic internal symlink encountered while copying")
	}
	visited[realDir] = true
	defer delete(visited, realDir)
	directory, err := safeRootOpen(scope, root, sourceRel)
	if err != nil {
		return 0, fmt.Errorf("failed to read copy source directory: %w", err)
	}
	entries, readErr := directory.ReadDir(-1)
	directory.Close()
	if readErr != nil {
		return 0, readErr
	}
	var total int64
	for _, entry := range entries {
		if entry.Name() == util.CloudReserveDirName || entry.Name() == util.CloudDeleteDirName {
			return 0, shareForbidden("copy source contains internal storage")
		}
		size, err := rootedCopySize(scope, root, joinRootRelative(sourceRel, entry.Name()), visited)
		if err != nil {
			return 0, err
		}
		total += size
	}
	return total, nil
}

func copyRootedEntry(scope *resolvedShareScope, root *os.Root, sourceRel, destRel string, tracker *util.ProgressTracker, opID string, visited map[string]bool) error {
	if util.IsCanceled(opID) {
		return fmt.Errorf("operation canceled")
	}
	info, err := root.Lstat(sourceRel)
	if err != nil {
		return fmt.Errorf("failed to inspect copy source: %w", err)
	}
	if info.Mode()&os.ModeSymlink != 0 {
		info, err = safeRootStat(scope, root, sourceRel)
		if err != nil {
			return shareForbidden("copy source symlink escaped the authorized share")
		}
	}
	if info.IsDir() {
		realDir, resolveErr := filepath.EvalSymlinks(rootActualPath(scope, sourceRel))
		if resolveErr != nil {
			return resolveErr
		}
		if visited[realDir] {
			return shareForbidden("cyclic internal symlink encountered while copying")
		}
		visited[realDir] = true
		defer delete(visited, realDir)

		if destInfo, statErr := root.Lstat(destRel); statErr == nil {
			if !destInfo.IsDir() {
				destRel, err = uniqueRootPath(root, destRel)
				if err != nil {
					return err
				}
			}
		} else if !os.IsNotExist(statErr) {
			return statErr
		}
		if err := root.MkdirAll(destRel, 0o755); err != nil {
			return fmt.Errorf("failed to create copy destination: %w", err)
		}
		directory, err := safeRootOpen(scope, root, sourceRel)
		if err != nil {
			return fmt.Errorf("failed to read copy source directory: %w", err)
		}
		entries, readErr := directory.ReadDir(-1)
		directory.Close()
		if readErr != nil {
			return readErr
		}
		for _, entry := range entries {
			if entry.Name() == util.CloudReserveDirName || entry.Name() == util.CloudDeleteDirName {
				return shareForbidden("copy source contains internal storage")
			}
			if err := copyRootedEntry(scope, root, joinRootRelative(sourceRel, entry.Name()), joinRootRelative(destRel, entry.Name()), tracker, opID, visited); err != nil {
				return err
			}
		}
		return nil
	}

	destRel, err = uniqueRootPath(root, destRel)
	if err != nil {
		return err
	}
	sourceFile, err := safeRootOpen(scope, root, sourceRel)
	if err != nil {
		return fmt.Errorf("failed to open copy source: %w", err)
	}
	defer sourceFile.Close()
	sourceInfo, err := sourceFile.Stat()
	if err != nil {
		return err
	}
	destFile, err := root.OpenFile(destRel, os.O_WRONLY|os.O_CREATE|os.O_EXCL, sourceInfo.Mode().Perm())
	if err != nil {
		return fmt.Errorf("failed to create copy destination file: %w", err)
	}
	written, copyErr := io.Copy(destFile, sourceFile)
	closeErr := destFile.Close()
	if copyErr != nil {
		_ = root.Remove(destRel)
		return fmt.Errorf("failed to copy file: %w", copyErr)
	}
	if closeErr != nil {
		_ = root.Remove(destRel)
		return closeErr
	}
	if tracker != nil {
		tracker.Update(written)
		tracker.FileCompleted()
	}
	return nil
}

func moveRootedPaths(scope *resolvedShareScope, root *os.Root, sources []string, destRel string, tracker *util.ProgressTracker, opID string) error {
	if err := root.MkdirAll(destRel, 0o755); err != nil {
		return fmt.Errorf("failed to create destination directory: %w", err)
	}
	for _, sourceRel := range sources {
		if util.IsCanceled(opID) {
			return fmt.Errorf("operation canceled")
		}
		desired := joinRootRelative(destRel, path.Base(sourceRel))
		if path.Dir(sourceRel) == path.Clean(destRel) {
			return fmt.Errorf("cannot move items to the same directory")
		}
		if err := moveRootedEntry(root, sourceRel, desired, tracker, opID); err != nil {
			return err
		}
	}
	return nil
}

func moveRootedEntry(root *os.Root, sourceRel, destRel string, tracker *util.ProgressTracker, opID string) error {
	info, err := root.Lstat(sourceRel)
	if err != nil {
		return fmt.Errorf("failed to inspect move source: %w", err)
	}
	if info.IsDir() {
		if destInfo, statErr := root.Lstat(destRel); statErr == nil && destInfo.IsDir() {
			return mergeRootedDirectories(root, sourceRel, destRel, tracker, opID)
		} else if statErr == nil {
			destRel, err = uniqueRootPath(root, destRel)
			if err != nil {
				return err
			}
		} else if !os.IsNotExist(statErr) {
			return statErr
		}
		if err := root.Rename(sourceRel, destRel); err != nil {
			return fmt.Errorf("failed to move directory: %w", err)
		}
		if tracker != nil {
			tracker.FileCompleted()
		}
		return nil
	}

	destRel, err = uniqueRootPath(root, destRel)
	if err != nil {
		return err
	}
	if err := root.Rename(sourceRel, destRel); err != nil {
		return fmt.Errorf("failed to move source: %w", err)
	}
	if tracker != nil {
		tracker.FileCompleted()
	}
	return nil
}

func mergeRootedDirectories(root *os.Root, sourceRel, destRel string, tracker *util.ProgressTracker, opID string) error {
	directory, err := root.Open(sourceRel)
	if err != nil {
		return err
	}
	entries, readErr := directory.ReadDir(-1)
	directory.Close()
	if readErr != nil {
		return readErr
	}
	for _, entry := range entries {
		if entry.Name() == util.CloudReserveDirName || entry.Name() == util.CloudDeleteDirName {
			return shareForbidden("move source contains internal storage")
		}
		if err := moveRootedEntry(root, joinRootRelative(sourceRel, entry.Name()), joinRootRelative(destRel, entry.Name()), tracker, opID); err != nil {
			return err
		}
	}
	return root.Remove(sourceRel)
}

func uniqueRootPath(root *os.Root, desired string) (string, error) {
	desired = path.Clean(desired)
	if _, err := root.Lstat(desired); os.IsNotExist(err) {
		return desired, nil
	} else if err != nil {
		return "", err
	}

	dir := path.Dir(desired)
	base := path.Base(desired)
	ext := path.Ext(base)
	nameWithoutExt := strings.TrimSuffix(base, ext)
	for i := 1; ; i++ {
		candidate := joinRootRelative(dir, fmt.Sprintf("%s (%d)%s", nameWithoutExt, i, ext))
		if _, err := root.Lstat(candidate); os.IsNotExist(err) {
			return candidate, nil
		} else if err != nil {
			return "", err
		}
	}
}
