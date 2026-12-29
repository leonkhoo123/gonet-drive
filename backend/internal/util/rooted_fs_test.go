package util

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestRootedFS_UniquePathUsesLstatAndPreservesNamingVariants(t *testing.T) {
	rootDir := t.TempDir()
	require.NoError(t, os.Symlink(filepath.Join(rootDir, "missing.txt"), filepath.Join(rootDir, "file.txt")))

	fs, err := OpenRootedFS(rootDir, RootedFSOptions{})
	require.NoError(t, err)
	defer fs.Close()

	spaced, err := fs.UniquePath("file.txt", UniqueSpaced)
	require.NoError(t, err)
	assert.Equal(t, "file (1).txt", spaced)

	require.NoError(t, os.WriteFile(filepath.Join(rootDir, "file (1).txt"), []byte("occupied"), 0o644))
	spaced, err = fs.UniquePath("file.txt", UniqueSpaced)
	require.NoError(t, err)
	assert.Equal(t, "file (2).txt", spaced)

	compact, err := fs.UniquePath("file.txt", UniqueCompact)
	require.NoError(t, err)
	assert.Equal(t, "file(1).txt", compact)
}

func TestRootedFS_ResolveLexicalPathAllowsMissingRecycleBinUnderReserve(t *testing.T) {
	repoRoot := t.TempDir()
	require.NoError(t, os.MkdirAll(filepath.Join(repoRoot, CloudReserveDirName), 0o755))

	fs, err := OpenOwnerRootedFS(repoRoot)
	require.NoError(t, err)
	defer fs.Close()

	binPath := filepath.Join(repoRoot, CloudReserveDirName, CloudDeleteDirName)
	rel, err := fs.ResolveLexicalPath(binPath, true, true)
	require.NoError(t, err)
	assert.Equal(t, CloudReserveDirName+"/"+CloudDeleteDirName, rel)

	_, err = fs.ResolveLexicalPath(filepath.Join(repoRoot, CloudReserveDirName, "other"), true, true)
	assert.Error(t, err)

	outside := t.TempDir()
	require.NoError(t, os.Symlink(outside, filepath.Join(repoRoot, "escape")))
	_, err = fs.ResolveLexicalPath(filepath.Join(repoRoot, "escape", "new"), true, true)
	assert.Error(t, err)
}

func TestRootedFS_ExistingDestinationRejectsDanglingAndEscapingSymlink(t *testing.T) {
	rootDir := t.TempDir()
	outside := t.TempDir()
	require.NoError(t, os.Symlink(filepath.Join(outside, "missing.txt"), filepath.Join(rootDir, "dangling.txt")))
	require.NoError(t, os.WriteFile(filepath.Join(outside, "secret.txt"), []byte("secret"), 0o644))
	require.NoError(t, os.Symlink(filepath.Join(outside, "secret.txt"), filepath.Join(rootDir, "escape.txt")))

	fs, err := OpenRootedFS(rootDir, RootedFSOptions{})
	require.NoError(t, err)
	defer fs.Close()

	for _, name := range []string{"dangling.txt", "escape.txt"} {
		exists, err := fs.ExistingDestination(name)
		assert.True(t, exists, name)
		assert.Error(t, err, name)
	}
}

func TestRenameFile_RejectsEscapingDestinationSymlink(t *testing.T) {
	root := t.TempDir()
	outside := t.TempDir()
	source := filepath.Join(root, "source.txt")
	require.NoError(t, os.WriteFile(source, []byte("content"), 0o644))
	outsideTarget := filepath.Join(outside, "target.txt")
	require.NoError(t, os.WriteFile(outsideTarget, []byte("outside"), 0o644))
	require.NoError(t, os.Symlink(outsideTarget, filepath.Join(root, "destination.txt")))

	assert.Error(t, RenameFile(source, "destination.txt"))
	assert.FileExists(t, source)
	content, err := os.ReadFile(outsideTarget)
	require.NoError(t, err)
	assert.Equal(t, "outside", string(content))
}

func TestResolveDuplicatePath_CompactNamingAndDanglingSymlink(t *testing.T) {
	root := t.TempDir()
	require.NoError(t, os.Symlink(filepath.Join(root, "missing.txt"), filepath.Join(root, "video.mp4")))

	resolved, err := ResolveDuplicatePath(root, "video.mp4")
	require.NoError(t, err)
	assert.Equal(t, filepath.Join(root, "video(1).mp4"), resolved)

	require.NoError(t, os.WriteFile(filepath.Join(root, "video(1).mp4"), []byte("occupied"), 0o644))
	resolved, err = ResolveDuplicatePath(root, "video.mp4")
	require.NoError(t, err)
	assert.Equal(t, filepath.Join(root, "video(2).mp4"), resolved)
}

func TestRootedFS_MoveEntriesRollbackRestoresSimpleMoveWithoutTouchingExistingDestination(t *testing.T) {
	root := t.TempDir()
	require.NoError(t, os.WriteFile(filepath.Join(root, "move.txt"), []byte("moved"), 0o644))
	require.NoError(t, os.MkdirAll(filepath.Join(root, "dest"), 0o755))
	require.NoError(t, os.WriteFile(filepath.Join(root, "dest", "move.txt"), []byte("keep"), 0o644))

	fs, err := OpenRootedFS(root, RootedFSOptions{})
	require.NoError(t, err)
	defer fs.Close()

	err = fs.MoveEntries([]string{"move.txt", "missing.txt"}, "dest", MoveOptions{
		Naming:            UniqueSpaced,
		RollbackOnFailure: true,
	})
	require.Error(t, err)

	assert.Equal(t, "moved", mustReadStringFile(t, filepath.Join(root, "move.txt")))
	assert.Equal(t, "keep", mustReadStringFile(t, filepath.Join(root, "dest", "move.txt")))
	assert.NoFileExists(t, filepath.Join(root, "dest", "move (1).txt"))
}

func TestRootedFS_MoveEntriesRollbackMergedDirectoryPreservesExistingDestination(t *testing.T) {
	root := t.TempDir()
	require.NoError(t, os.MkdirAll(filepath.Join(root, "source-dir"), 0o755))
	require.NoError(t, os.WriteFile(filepath.Join(root, "source-dir", "moved.txt"), []byte("moved"), 0o644))
	require.NoError(t, os.MkdirAll(filepath.Join(root, "dest", "source-dir"), 0o755))
	require.NoError(t, os.WriteFile(filepath.Join(root, "dest", "source-dir", "keep.txt"), []byte("keep"), 0o644))

	fs, err := OpenRootedFS(root, RootedFSOptions{})
	require.NoError(t, err)
	defer fs.Close()

	err = fs.MoveEntries([]string{"source-dir", "missing.txt"}, "dest", MoveOptions{
		Naming:                     UniqueSpaced,
		FallbackMergeOnRenameError: true,
		RollbackOnFailure:          true,
	})
	require.Error(t, err)

	assert.Equal(t, "moved", mustReadStringFile(t, filepath.Join(root, "source-dir", "moved.txt")))
	assert.NoFileExists(t, filepath.Join(root, "source-dir", "keep.txt"))
	assert.Equal(t, "keep", mustReadStringFile(t, filepath.Join(root, "dest", "source-dir", "keep.txt")))
	assert.NoFileExists(t, filepath.Join(root, "dest", "source-dir", "moved.txt"))
}

func TestRootedFS_MoveEntriesRollbackCancellationDuringMergeRestoresMovedChildren(t *testing.T) {
	root := t.TempDir()
	require.NoError(t, os.MkdirAll(filepath.Join(root, "partial"), 0o755))
	require.NoError(t, os.WriteFile(filepath.Join(root, "partial", "one.txt"), []byte("one"), 0o644))
	require.NoError(t, os.WriteFile(filepath.Join(root, "partial", "two.txt"), []byte("two"), 0o644))
	require.NoError(t, os.MkdirAll(filepath.Join(root, "dest", "partial"), 0o755))
	require.NoError(t, os.WriteFile(filepath.Join(root, "dest", "partial", "keep.txt"), []byte("keep"), 0o644))

	fs, err := OpenRootedFS(root, RootedFSOptions{})
	require.NoError(t, err)
	defer fs.Close()

	opID := "rollback-cancel-merge"
	defer GlobalCancelCache.Delete(opID)
	tracker := NewProgressTracker()
	tracker.LastLogTime = time.Time{}
	tracker.OnProgress = func(*ProgressTracker) {
		SetCancelOperation(opID)
	}

	err = fs.MoveEntries([]string{"partial"}, "dest", MoveOptions{
		Tracker:           tracker,
		OpID:              opID,
		Naming:            UniqueSpaced,
		RollbackOnFailure: true,
	})
	require.Error(t, err)
	assert.Contains(t, err.Error(), "operation canceled")

	assert.Equal(t, "one", mustReadStringFile(t, filepath.Join(root, "partial", "one.txt")))
	assert.Equal(t, "two", mustReadStringFile(t, filepath.Join(root, "partial", "two.txt")))
	assert.Equal(t, "keep", mustReadStringFile(t, filepath.Join(root, "dest", "partial", "keep.txt")))
	assert.NoFileExists(t, filepath.Join(root, "dest", "partial", "one.txt"))
	assert.NoFileExists(t, filepath.Join(root, "dest", "partial", "two.txt"))
}

func TestRootedFS_RemoveAllRejectsProtectedRoots(t *testing.T) {
	repoRoot := t.TempDir()
	require.NoError(t, os.MkdirAll(filepath.Join(repoRoot, CloudReserveDirName), 0o755))
	fs, err := OpenOwnerRootedFS(repoRoot)
	require.NoError(t, err)
	defer fs.Close()

	for _, relative := range []string{".", ".cloud_reserve"} {
		err := fs.RemoveAll(relative)
		require.Error(t, err, relative)
		assert.ErrorIs(t, err, ErrPolicy, relative)
	}
	assert.DirExists(t, filepath.Join(repoRoot, CloudReserveDirName))
}

func TestRootedFS_ExistingDestinationDistinguishesPolicyAndIOErrors(t *testing.T) {
	root := t.TempDir()
	outside := t.TempDir()
	require.NoError(t, os.Symlink(filepath.Join(outside, "missing.txt"), filepath.Join(root, "dangling.txt")))

	fs, err := OpenRootedFS(root, RootedFSOptions{})
	require.NoError(t, err)
	defer fs.Close()

	_, err = fs.ExistingDestination("dangling.txt")
	require.Error(t, err)
	assert.ErrorIs(t, err, ErrPolicy)
	assert.Equal(t, "destination symlink is outside the allowed root", err.Error())

	_, err = fs.ExistingDestination(strings.Repeat("a", 300))
	require.Error(t, err)
	assert.NotErrorIs(t, err, ErrPolicy)

	forbidden := errors.New("forbidden sentinel")
	wrappedFS, err := OpenRootedFS(root, RootedFSOptions{
		Forbidden: func(format string, args ...any) error {
			return fmt.Errorf("%w: %s", forbidden, fmt.Sprintf(format, args...))
		},
	})
	require.NoError(t, err)
	defer wrappedFS.Close()

	_, err = wrappedFS.ExistingDestination("dangling.txt")
	require.Error(t, err)
	assert.ErrorIs(t, err, ErrPolicy)
	assert.ErrorIs(t, err, forbidden)
	assert.Contains(t, err.Error(), "destination symlink is outside the allowed root")
}

func TestLegacyFileWrappersAcceptRelativePaths(t *testing.T) {
	t.Run("copy", func(t *testing.T) {
		root := t.TempDir()
		t.Chdir(root)
		require.NoError(t, os.MkdirAll("src", 0o755))
		require.NoError(t, os.MkdirAll("dest", 0o755))
		require.NoError(t, os.WriteFile(filepath.Join("src", "file.txt"), []byte("copy"), 0o644))

		require.NoError(t, CopyFiles(NewProgressTracker(), []string{"src/file.txt"}, "dest", "relative-copy", false, nil))
		assert.Equal(t, "copy", mustReadStringFile(t, filepath.Join(root, "dest", "file.txt")))
		assert.FileExists(t, filepath.Join(root, "src", "file.txt"))
	})

	t.Run("move", func(t *testing.T) {
		root := t.TempDir()
		t.Chdir(root)
		require.NoError(t, os.MkdirAll("src", 0o755))
		require.NoError(t, os.MkdirAll("dest", 0o755))
		require.NoError(t, os.WriteFile(filepath.Join("src", "file.txt"), []byte("move"), 0o644))

		require.NoError(t, MoveFiles(NewProgressTracker(), []string{"src/file.txt"}, "dest", "relative-move"))
		assert.Equal(t, "move", mustReadStringFile(t, filepath.Join(root, "dest", "file.txt")))
		assert.NoFileExists(t, filepath.Join(root, "src", "file.txt"))
	})

	t.Run("permanent delete", func(t *testing.T) {
		root := t.TempDir()
		t.Chdir(root)
		require.NoError(t, os.MkdirAll("src", 0o755))
		require.NoError(t, os.WriteFile(filepath.Join("src", "file.txt"), []byte("delete"), 0o644))

		require.NoError(t, DeleteFilesPermanent(NewProgressTracker(), []string{"src/file.txt"}, "relative-delete", nil))
		assert.NoFileExists(t, filepath.Join(root, "src", "file.txt"))
	})
}

func TestCopyFilesInRepo_RollbackPreservesPreexistingMergedDestination(t *testing.T) {
	root := t.TempDir()
	sourceMerge := filepath.Join(root, "source", "mergeA")
	require.NoError(t, os.MkdirAll(sourceMerge, 0o755))

	destDir := filepath.Join(root, "dest")
	destMergeA := filepath.Join(destDir, "mergeA")
	destMergeB := filepath.Join(destDir, "mergeB")
	require.NoError(t, os.MkdirAll(destMergeA, 0o755))
	require.NoError(t, os.MkdirAll(destMergeB, 0o755))
	require.NoError(t, os.WriteFile(filepath.Join(destMergeA, "keepA.txt"), []byte("keepA"), 0o644))
	require.NoError(t, os.WriteFile(filepath.Join(destMergeB, "keepB.txt"), []byte("keepB"), 0o644))

	opID := "copyroll"
	stagedDir := filepath.Join(destDir, ".file_opt_temp_"+opID)
	stagedMergeA := filepath.Join(stagedDir, "mergeA")
	stagedMergeB := filepath.Join(stagedDir, "mergeB")
	require.NoError(t, os.MkdirAll(stagedMergeA, 0o755))
	require.NoError(t, os.MkdirAll(stagedMergeB, 0o755))
	require.NoError(t, os.WriteFile(filepath.Join(stagedMergeA, "plantedA.txt"), []byte("plantedA"), 0o644))
	require.NoError(t, os.WriteFile(filepath.Join(stagedMergeB, "plantedB.txt"), []byte("plantedB"), 0o644))

	// The first staged directory is merged into its pre-existing destination
	// directory. Its first finalization move triggers this callback, which
	// removes the other staged top-level entry so a later finalization move
	// fails deterministically after a destination directory has been merged.
	tracker := NewProgressTracker()
	tracker.LastLogTime = time.Time{}
	failed := false
	tracker.OnProgress = func(pt *ProgressTracker) {
		if failed {
			return
		}
		failed = true
		if _, err := os.Stat(filepath.Join(destMergeA, "plantedA.txt")); err == nil {
			_ = os.RemoveAll(stagedMergeB)
		} else {
			_ = os.RemoveAll(stagedMergeA)
		}
	}

	err := CopyFilesInRepo(root, tracker, []string{sourceMerge}, destDir, opID, false, nil)
	require.Error(t, err)

	assert.Equal(t, "keepA", mustReadStringFile(t, filepath.Join(destMergeA, "keepA.txt")))
	assert.Equal(t, "keepB", mustReadStringFile(t, filepath.Join(destMergeB, "keepB.txt")))
	assert.NoFileExists(t, filepath.Join(destMergeA, "plantedA.txt"))
	assert.NoFileExists(t, filepath.Join(destMergeB, "plantedB.txt"))
	assert.DirExists(t, sourceMerge)
	assert.NoDirExists(t, stagedDir)
}

func mustReadStringFile(t *testing.T, filePath string) string {
	t.Helper()
	content, err := os.ReadFile(filePath)
	require.NoError(t, err)
	return string(content)
}
