package util

import (
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func newCancelAfterFirstFileTracker(opID string) *ProgressTracker {
	tracker := NewProgressTracker()
	tracker.LastLogTime = time.Now().Add(-time.Second)
	tracker.OnProgress = func(*ProgressTracker) {
		SetCancelOperation(opID)
	}
	return tracker
}

func TestMoveFiles_FileConflictActions(t *testing.T) {
	tests := []struct {
		name           string
		action         ConflictAction
		expectedDest   string
		expectUnique   bool
		expectedUnique string
		expectedRemove int64
	}{
		{name: "replace", action: ConflictReplace, expectedDest: "new", expectedRemove: int64(len("old"))},
		{name: "keepBoth", action: ConflictKeepBoth, expectedDest: "old", expectUnique: true, expectedUnique: "new"},
		{name: "skip", action: ConflictSkip, expectedDest: "old"},
		{name: "legacy", action: ConflictDefault, expectedDest: "old", expectUnique: true, expectedUnique: "new"},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			root := t.TempDir()
			srcDir := filepath.Join(root, "src")
			destDir := filepath.Join(root, "dest")
			src := filepath.Join(srcDir, "a.txt")
			writeConflictTestFile(t, src, "new")
			writeConflictTestFile(t, filepath.Join(destDir, "a.txt"), "old")

			opts := ConflictOptions{Decisions: map[string]ConflictAction{src: tt.action}}
			removedBytes, err := MoveFiles(NewProgressTracker(), []string{src}, destDir, "move1", opts)
			require.NoError(t, err)
			assert.Equal(t, tt.expectedRemove, removedBytes)

			assert.Equal(t, tt.expectedDest, readConflictTestFile(t, filepath.Join(destDir, "a.txt")))

			_, srcErr := os.Stat(src)
			if tt.action == ConflictSkip {
				assert.NoError(t, srcErr)
				assert.Equal(t, "new", readConflictTestFile(t, src))
			} else {
				assert.True(t, os.IsNotExist(srcErr))
			}

			uniquePath := filepath.Join(destDir, "a (1).txt")
			if tt.expectUnique {
				assert.Equal(t, tt.expectedUnique, readConflictTestFile(t, uniquePath))
			} else {
				_, err := os.Stat(uniquePath)
				assert.True(t, os.IsNotExist(err))
			}
		})
	}
}

func TestMoveFiles_DecisionIgnoredWhenNoDestinationConflict(t *testing.T) {
	root := t.TempDir()
	src := filepath.Join(root, "src", "a.txt")
	destDir := filepath.Join(root, "dest")
	writeConflictTestFile(t, src, "content")
	require.NoError(t, os.MkdirAll(destDir, 0755))

	opts := ConflictOptions{Decisions: map[string]ConflictAction{src: ConflictSkip}}
	removedBytes, err := MoveFiles(NewProgressTracker(), []string{src}, destDir, "move2", opts)
	require.NoError(t, err)
	assert.Equal(t, int64(0), removedBytes)
	assert.Equal(t, "content", readConflictTestFile(t, filepath.Join(destDir, "a.txt")))
	_, err = os.Stat(src)
	assert.True(t, os.IsNotExist(err))
}

func TestMoveFiles_FolderReplaceMergesAndOverwrites(t *testing.T) {
	root := t.TempDir()
	src := filepath.Join(root, "src", "folder")
	destDir := filepath.Join(root, "dest")
	dest := filepath.Join(destDir, "folder")

	writeConflictTestFile(t, filepath.Join(src, "a.txt"), "new a")
	writeConflictTestFile(t, filepath.Join(src, "b.txt"), "new b")
	writeConflictTestFile(t, filepath.Join(src, "sub", "c.txt"), "new c")
	writeConflictTestFile(t, filepath.Join(dest, "a.txt"), "old a")
	writeConflictTestFile(t, filepath.Join(dest, "keep.txt"), "keep")
	writeConflictTestFile(t, filepath.Join(dest, "sub", "c.txt"), "old c")
	writeConflictTestFile(t, filepath.Join(dest, "sub", "d.txt"), "old d")

	opts := ConflictOptions{Default: ConflictReplace}
	removedBytes, err := MoveFiles(NewProgressTracker(), []string{src}, destDir, "move3", opts)
	require.NoError(t, err)
	assert.Equal(t, int64(len("old a")+len("old c")), removedBytes)

	assert.Equal(t, "new a", readConflictTestFile(t, filepath.Join(dest, "a.txt")))
	assert.Equal(t, "keep", readConflictTestFile(t, filepath.Join(dest, "keep.txt")))
	assert.Equal(t, "new b", readConflictTestFile(t, filepath.Join(dest, "b.txt")))
	assert.Equal(t, "new c", readConflictTestFile(t, filepath.Join(dest, "sub", "c.txt")))
	assert.Equal(t, "old d", readConflictTestFile(t, filepath.Join(dest, "sub", "d.txt")))
	_, err = os.Stat(src)
	assert.True(t, os.IsNotExist(err))
	_, err = os.Stat(filepath.Join(destDir, "folder (1)"))
	assert.True(t, os.IsNotExist(err))
}

func TestMoveFiles_FolderReplaceTypeMismatch(t *testing.T) {
	root := t.TempDir()
	src := filepath.Join(root, "src", "folder")
	destDir := filepath.Join(root, "dest")
	writeConflictTestFile(t, filepath.Join(src, "a.txt"), "new")
	writeConflictTestFile(t, filepath.Join(destDir, "folder"), "old file")

	opts := ConflictOptions{Default: ConflictReplace}
	removedBytes, err := MoveFiles(NewProgressTracker(), []string{src}, destDir, "move4", opts)
	require.NoError(t, err)
	assert.Equal(t, int64(len("old file")), removedBytes)

	info, err := os.Stat(filepath.Join(destDir, "folder"))
	require.NoError(t, err)
	assert.True(t, info.IsDir())
	assert.Equal(t, "new", readConflictTestFile(t, filepath.Join(destDir, "folder", "a.txt")))
}

func TestMoveFiles_FolderReplaceTypeMismatches(t *testing.T) {
	t.Run("top level file over folder", func(t *testing.T) {
		root := t.TempDir()
		src := filepath.Join(root, "src", "item")
		destDir := filepath.Join(root, "dest")
		writeConflictTestFile(t, src, "new file")
		writeConflictTestFile(t, filepath.Join(destDir, "item", "old.txt"), "old content")

		opts := ConflictOptions{Default: ConflictReplace}
		removedBytes, err := MoveFiles(NewProgressTracker(), []string{src}, destDir, "moveType1", opts)
		require.NoError(t, err)
		assert.Equal(t, int64(len("old content")), removedBytes)

		info, err := os.Stat(filepath.Join(destDir, "item"))
		require.NoError(t, err)
		assert.False(t, info.IsDir())
		assert.Equal(t, "new file", readConflictTestFile(t, filepath.Join(destDir, "item")))
	})

	t.Run("nested mismatches", func(t *testing.T) {
		root := t.TempDir()
		src := filepath.Join(root, "src", "folder")
		destDir := filepath.Join(root, "dest")
		dest := filepath.Join(destDir, "folder")
		writeConflictTestFile(t, filepath.Join(src, "file_to_dir"), "new file")
		writeConflictTestFile(t, filepath.Join(src, "dir_to_file", "inner.txt"), "new inner")
		writeConflictTestFile(t, filepath.Join(dest, "file_to_dir", "old.txt"), "old in dir")
		writeConflictTestFile(t, filepath.Join(dest, "dir_to_file"), "old file")

		opts := ConflictOptions{Default: ConflictReplace}
		removedBytes, err := MoveFiles(NewProgressTracker(), []string{src}, destDir, "moveType2", opts)
		require.NoError(t, err)
		assert.Equal(t, int64(len("old in dir")+len("old file")), removedBytes)

		info, err := os.Stat(filepath.Join(dest, "file_to_dir"))
		require.NoError(t, err)
		assert.False(t, info.IsDir())
		assert.Equal(t, "new file", readConflictTestFile(t, filepath.Join(dest, "file_to_dir")))

		info, err = os.Stat(filepath.Join(dest, "dir_to_file"))
		require.NoError(t, err)
		assert.True(t, info.IsDir())
		assert.Equal(t, "new inner", readConflictTestFile(t, filepath.Join(dest, "dir_to_file", "inner.txt")))
	})
}

func TestMoveFiles_FolderKeepBothRenamesFolder(t *testing.T) {
	root := t.TempDir()
	src := filepath.Join(root, "src", "folder")
	destDir := filepath.Join(root, "dest")
	dest := filepath.Join(destDir, "folder")

	writeConflictTestFile(t, filepath.Join(src, "a.txt"), "new")
	writeConflictTestFile(t, filepath.Join(dest, "a.txt"), "old")

	opts := ConflictOptions{Default: ConflictKeepBoth}
	removedBytes, err := MoveFiles(NewProgressTracker(), []string{src}, destDir, "move5", opts)
	require.NoError(t, err)
	assert.Equal(t, int64(0), removedBytes)

	assert.Equal(t, "old", readConflictTestFile(t, filepath.Join(dest, "a.txt")))
	assert.Equal(t, "new", readConflictTestFile(t, filepath.Join(destDir, "folder (1)", "a.txt")))
	_, err = os.Stat(src)
	assert.True(t, os.IsNotExist(err))
}

func TestMoveFiles_FolderSkip(t *testing.T) {
	root := t.TempDir()
	src := filepath.Join(root, "src", "folder")
	destDir := filepath.Join(root, "dest")
	dest := filepath.Join(destDir, "folder")

	writeConflictTestFile(t, filepath.Join(src, "a.txt"), "new")
	writeConflictTestFile(t, filepath.Join(dest, "a.txt"), "old")

	opts := ConflictOptions{Default: ConflictSkip}
	removedBytes, err := MoveFiles(NewProgressTracker(), []string{src}, destDir, "move6", opts)
	require.NoError(t, err)
	assert.Equal(t, int64(0), removedBytes)

	assert.Equal(t, "old", readConflictTestFile(t, filepath.Join(dest, "a.txt")))
	assert.Equal(t, "new", readConflictTestFile(t, filepath.Join(src, "a.txt")))
	_, err = os.Stat(filepath.Join(destDir, "folder (1)"))
	assert.True(t, os.IsNotExist(err))
}

func TestMoveFiles_LegacyFolderMergeAutoRenamesNestedFiles(t *testing.T) {
	root := t.TempDir()
	src := filepath.Join(root, "src", "folder")
	destDir := filepath.Join(root, "dest")
	dest := filepath.Join(destDir, "folder")

	writeConflictTestFile(t, filepath.Join(src, "a.txt"), "new")
	writeConflictTestFile(t, filepath.Join(src, "b.txt"), "only new")
	writeConflictTestFile(t, filepath.Join(dest, "a.txt"), "old")

	removedBytes, err := MoveFiles(NewProgressTracker(), []string{src}, destDir, "move7", ConflictOptions{})
	require.NoError(t, err)
	assert.Equal(t, int64(0), removedBytes)

	assert.Equal(t, "old", readConflictTestFile(t, filepath.Join(dest, "a.txt")))
	assert.Equal(t, "new", readConflictTestFile(t, filepath.Join(dest, "a (1).txt")))
	assert.Equal(t, "only new", readConflictTestFile(t, filepath.Join(dest, "b.txt")))
}

func TestMoveFiles_SameBatchDuplicateBasenames(t *testing.T) {
	t.Run("legacy sequential", func(t *testing.T) {
		root := t.TempDir()
		src1 := filepath.Join(root, "src1", "a.txt")
		src2 := filepath.Join(root, "src2", "a.txt")
		destDir := filepath.Join(root, "dest")
		writeConflictTestFile(t, src1, "one")
		writeConflictTestFile(t, src2, "two")

		removedBytes, err := MoveFiles(NewProgressTracker(), []string{src1, src2}, destDir, "moveBatch1", ConflictOptions{})
		require.NoError(t, err)
		assert.Equal(t, int64(0), removedBytes)

		assert.Equal(t, "one", readConflictTestFile(t, filepath.Join(destDir, "a.txt")))
		assert.Equal(t, "two", readConflictTestFile(t, filepath.Join(destDir, "a (1).txt")))
		_, err = os.Stat(src1)
		assert.True(t, os.IsNotExist(err))
		_, err = os.Stat(src2)
		assert.True(t, os.IsNotExist(err))
	})

	t.Run("execution time decisions", func(t *testing.T) {
		root := t.TempDir()
		src1 := filepath.Join(root, "src1", "a.txt")
		src2 := filepath.Join(root, "src2", "a.txt")
		src3 := filepath.Join(root, "src3", "a.txt")
		destDir := filepath.Join(root, "dest")
		writeConflictTestFile(t, src1, "one")
		writeConflictTestFile(t, src2, "two")
		writeConflictTestFile(t, src3, "three")
		opts := ConflictOptions{Decisions: map[string]ConflictAction{
			src2: ConflictSkip,
			src3: ConflictKeepBoth,
		}}

		removedBytes, err := MoveFiles(NewProgressTracker(), []string{src1, src2, src3}, destDir, "moveBatch2", opts)
		require.NoError(t, err)
		assert.Equal(t, int64(0), removedBytes)

		assert.Equal(t, "one", readConflictTestFile(t, filepath.Join(destDir, "a.txt")))
		assert.Equal(t, "three", readConflictTestFile(t, filepath.Join(destDir, "a (1).txt")))
		_, err = os.Stat(src1)
		assert.True(t, os.IsNotExist(err))
		assert.Equal(t, "two", readConflictTestFile(t, src2))
		_, err = os.Stat(src3)
		assert.True(t, os.IsNotExist(err))
	})
}

func TestMoveFiles_RollbackPreservesPreexistingMerge(t *testing.T) {
	root := t.TempDir()
	srcDir := filepath.Join(root, "src")
	destDir := filepath.Join(root, "dest")
	srcFolder := filepath.Join(srcDir, "folder")
	writeConflictTestFile(t, filepath.Join(srcFolder, "new.txt"), "merged")
	writeConflictTestFile(t, filepath.Join(destDir, "folder", "old.txt"), "keep old")
	srcSecond := filepath.Join(srcDir, "second.txt")
	writeConflictTestFile(t, srcSecond, "second")

	opID := "moveRollbackMerge1"
	tracker := newCancelAfterFirstFileTracker(opID)
	removedBytes, err := MoveFiles(tracker, []string{srcFolder, srcSecond}, destDir, opID, ConflictOptions{})
	require.Error(t, err)
	assert.Equal(t, int64(0), removedBytes)

	assert.Equal(t, "keep old", readConflictTestFile(t, filepath.Join(destDir, "folder", "old.txt")))
	assert.Equal(t, "merged", readConflictTestFile(t, filepath.Join(destDir, "folder", "new.txt")))
	_, err = os.Stat(srcFolder)
	assert.True(t, os.IsNotExist(err))
	assert.Equal(t, "second", readConflictTestFile(t, srcSecond))
	_, err = os.Stat(filepath.Join(destDir, "second.txt"))
	assert.True(t, os.IsNotExist(err))
}

func TestMoveFiles_RollbackCleansNewlyCreated(t *testing.T) {
	root := t.TempDir()
	srcDir := filepath.Join(root, "src")
	destDir := filepath.Join(root, "dest")
	srcFresh := filepath.Join(srcDir, "fresh.txt")
	writeConflictTestFile(t, srcFresh, "fresh")
	srcSecond := filepath.Join(srcDir, "second.txt")
	writeConflictTestFile(t, srcSecond, "second")

	opID := "moveRollbackNew1"
	tracker := newCancelAfterFirstFileTracker(opID)
	removedBytes, err := MoveFiles(tracker, []string{srcFresh, srcSecond}, destDir, opID, ConflictOptions{})
	require.Error(t, err)
	assert.Equal(t, int64(0), removedBytes)

	assert.Equal(t, "fresh", readConflictTestFile(t, srcFresh))
	_, err = os.Stat(filepath.Join(destDir, "fresh.txt"))
	assert.True(t, os.IsNotExist(err))
	assert.Equal(t, "second", readConflictTestFile(t, srcSecond))
}
