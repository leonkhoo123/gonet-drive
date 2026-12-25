package util

import (
	"os"
	"path/filepath"
)

// ConflictAction controls what happens when a destination item already exists.
type ConflictAction string

const (
	// ConflictDefault keeps legacy behavior (merge folders, auto-rename files).
	ConflictDefault ConflictAction = ""
	// ConflictKeepBoth keeps the existing item and places the new one under a unique name.
	ConflictKeepBoth ConflictAction = "keepBoth"
	// ConflictReplace replaces or merges over the existing destination item.
	ConflictReplace ConflictAction = "replace"
	// ConflictSkip leaves the existing destination item untouched.
	ConflictSkip ConflictAction = "skip"
)

// ConflictOptions specifies the default conflict action and per-source overrides.
type ConflictOptions struct {
	Default   ConflictAction
	Decisions map[string]ConflictAction
}

// ActionFor returns the decision for source, falling back to Default.
func (o ConflictOptions) ActionFor(source string) ConflictAction {
	if o.Decisions != nil {
		if action, ok := o.Decisions[source]; ok && action != ConflictDefault {
			return action
		}
		if action, ok := o.Decisions[filepath.Clean(source)]; ok && action != ConflictDefault {
			return action
		}
	}
	return o.Default
}

// pathSize returns the total size of regular files at path, recursing into directories.
func pathSize(path string) int64 {
	info, err := os.Stat(path)
	if err != nil {
		return 0
	}
	if !info.IsDir() {
		return info.Size()
	}
	var total int64
	filepath.WalkDir(path, func(_ string, entry os.DirEntry, err error) error {
		if err != nil || entry.IsDir() {
			return nil
		}
		if info, err := entry.Info(); err == nil {
			total += info.Size()
		}
		return nil
	})
	return total
}

// removedSizeForReplace returns the bytes of destination content that a
// replace action will delete or overwrite, mirroring the execution rules of
// CopyFiles/MoveFiles.
func removedSizeForReplace(source, dest string) int64 {
	destInfo, err := os.Stat(dest)
	if err != nil {
		return 0
	}
	sourceInfo, err := os.Stat(source)
	if err != nil {
		return 0
	}
	if !sourceInfo.IsDir() {
		return pathSize(dest)
	}
	if !destInfo.IsDir() {
		return pathSize(dest)
	}

	entries, err := os.ReadDir(source)
	if err != nil {
		return 0
	}
	var total int64
	for _, entry := range entries {
		total += removedSizeForReplace(
			filepath.Join(source, entry.Name()),
			filepath.Join(dest, entry.Name()),
		)
	}
	return total
}
