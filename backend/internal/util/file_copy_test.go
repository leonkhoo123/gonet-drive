package util

import (
	"os"
	"path/filepath"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func writeConflictTestFile(t *testing.T, path, content string) {
	t.Helper()
	require.NoError(t, os.MkdirAll(filepath.Dir(path), 0755))
	require.NoError(t, os.WriteFile(path, []byte(content), 0644))
}

func readConflictTestFile(t *testing.T, path string) string {
	t.Helper()
	content, err := os.ReadFile(path)
	require.NoError(t, err)
	return string(content)
}

func TestCopyFiles_FileConflictActions(t *testing.T) {
	tests := []struct {
		name           string
		action         ConflictAction
		expectedDest   string
		expectUnique   bool
		expectedUnique string
	}{
		{name: "replace", action: ConflictReplace, expectedDest: "new"},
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
			err := CopyFiles(NewProgressTracker(), []string{src}, destDir, "copy1", opts, nil)
			require.NoError(t, err)

			assert.Equal(t, tt.expectedDest, readConflictTestFile(t, filepath.Join(destDir, "a.txt")))
			assert.Equal(t, "new", readConflictTestFile(t, src))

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

func TestCopyFiles_SkipExcludedFromSizeCalculation(t *testing.T) {
	root := t.TempDir()
	src := filepath.Join(root, "src", "a.txt")
	destDir := filepath.Join(root, "dest")
	writeConflictTestFile(t, src, "new content")
	writeConflictTestFile(t, filepath.Join(destDir, "a.txt"), "old")

	var calculatedCopy, calculatedRemoved int64
	opts := ConflictOptions{Decisions: map[string]ConflictAction{src: ConflictSkip}}
	err := CopyFiles(NewProgressTracker(), []string{src}, destDir, "copy2", opts, func(copyBytes, removedBytes int64) error {
		calculatedCopy = copyBytes
		calculatedRemoved = removedBytes
		return nil
	})
	require.NoError(t, err)
	assert.Equal(t, int64(0), calculatedCopy)
	assert.Equal(t, int64(0), calculatedRemoved)
	assert.Equal(t, "old", readConflictTestFile(t, filepath.Join(destDir, "a.txt")))
}

func TestCopyFiles_DecisionIgnoredWhenNoDestinationConflict(t *testing.T) {
	root := t.TempDir()
	src := filepath.Join(root, "src", "a.txt")
	destDir := filepath.Join(root, "dest")
	writeConflictTestFile(t, src, "content")
	require.NoError(t, os.MkdirAll(destDir, 0755))

	opts := ConflictOptions{Decisions: map[string]ConflictAction{src: ConflictSkip}}
	require.NoError(t, CopyFiles(NewProgressTracker(), []string{src}, destDir, "copy3", opts, nil))
	assert.Equal(t, "content", readConflictTestFile(t, filepath.Join(destDir, "a.txt")))
}

func TestCopyFiles_FolderReplaceMergesAndOverwrites(t *testing.T) {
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
	require.NoError(t, CopyFiles(NewProgressTracker(), []string{src}, destDir, "copy4", opts, nil))

	assert.Equal(t, "new a", readConflictTestFile(t, filepath.Join(dest, "a.txt")))
	assert.Equal(t, "keep", readConflictTestFile(t, filepath.Join(dest, "keep.txt")))
	assert.Equal(t, "new b", readConflictTestFile(t, filepath.Join(dest, "b.txt")))
	assert.Equal(t, "new c", readConflictTestFile(t, filepath.Join(dest, "sub", "c.txt")))
	assert.Equal(t, "old d", readConflictTestFile(t, filepath.Join(dest, "sub", "d.txt")))
	assert.Equal(t, "new a", readConflictTestFile(t, filepath.Join(src, "a.txt")))
	_, err := os.Stat(filepath.Join(destDir, "folder (1)"))
	assert.True(t, os.IsNotExist(err))
}

func TestCopyFiles_LegacyFolderMergeAutoRenamesNestedFiles(t *testing.T) {
	root := t.TempDir()
	src := filepath.Join(root, "src", "folder")
	destDir := filepath.Join(root, "dest")
	dest := filepath.Join(destDir, "folder")

	writeConflictTestFile(t, filepath.Join(src, "a.txt"), "new a")
	writeConflictTestFile(t, filepath.Join(src, "sub", "a.txt"), "new nested")
	writeConflictTestFile(t, filepath.Join(src, "b.txt"), "only new")
	writeConflictTestFile(t, filepath.Join(dest, "a.txt"), "old a")
	writeConflictTestFile(t, filepath.Join(dest, "sub", "a.txt"), "old nested")

	require.NoError(t, CopyFiles(NewProgressTracker(), []string{src}, destDir, "copyLegacy", ConflictOptions{}, nil))

	assert.Equal(t, "old a", readConflictTestFile(t, filepath.Join(dest, "a.txt")))
	assert.Equal(t, "new a", readConflictTestFile(t, filepath.Join(dest, "a (1).txt")))
	assert.Equal(t, "old nested", readConflictTestFile(t, filepath.Join(dest, "sub", "a.txt")))
	assert.Equal(t, "new nested", readConflictTestFile(t, filepath.Join(dest, "sub", "a (1).txt")))
	assert.Equal(t, "only new", readConflictTestFile(t, filepath.Join(dest, "b.txt")))
}

func TestCopyFiles_FolderReplaceTypeMismatches(t *testing.T) {
	t.Run("top level file over folder", func(t *testing.T) {
		root := t.TempDir()
		src := filepath.Join(root, "src", "item")
		destDir := filepath.Join(root, "dest")
		writeConflictTestFile(t, src, "new file")
		writeConflictTestFile(t, filepath.Join(destDir, "item", "old.txt"), "old content")

		opts := ConflictOptions{Default: ConflictReplace}
		require.NoError(t, CopyFiles(NewProgressTracker(), []string{src}, destDir, "copyType1", opts, nil))

		info, err := os.Stat(filepath.Join(destDir, "item"))
		require.NoError(t, err)
		assert.False(t, info.IsDir())
		assert.Equal(t, "new file", readConflictTestFile(t, filepath.Join(destDir, "item")))
	})

	t.Run("top level folder over file", func(t *testing.T) {
		root := t.TempDir()
		src := filepath.Join(root, "src", "folder")
		destDir := filepath.Join(root, "dest")
		writeConflictTestFile(t, filepath.Join(src, "a.txt"), "new")
		writeConflictTestFile(t, filepath.Join(destDir, "folder"), "old file")

		opts := ConflictOptions{Default: ConflictReplace}
		require.NoError(t, CopyFiles(NewProgressTracker(), []string{src}, destDir, "copyType2", opts, nil))

		info, err := os.Stat(filepath.Join(destDir, "folder"))
		require.NoError(t, err)
		assert.True(t, info.IsDir())
		assert.Equal(t, "new", readConflictTestFile(t, filepath.Join(destDir, "folder", "a.txt")))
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
		require.NoError(t, CopyFiles(NewProgressTracker(), []string{src}, destDir, "copyType3", opts, nil))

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

func TestCopyFiles_SameBatchDuplicateBasenames(t *testing.T) {
	t.Run("legacy sequential", func(t *testing.T) {
		root := t.TempDir()
		src1 := filepath.Join(root, "src1", "a.txt")
		src2 := filepath.Join(root, "src2", "a.txt")
		destDir := filepath.Join(root, "dest")
		writeConflictTestFile(t, src1, "one")
		writeConflictTestFile(t, src2, "two")

		require.NoError(t, CopyFiles(NewProgressTracker(), []string{src1, src2}, destDir, "copyBatch1", ConflictOptions{}, nil))

		assert.Equal(t, "one", readConflictTestFile(t, filepath.Join(destDir, "a.txt")))
		assert.Equal(t, "two", readConflictTestFile(t, filepath.Join(destDir, "a (1).txt")))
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

		require.NoError(t, CopyFiles(NewProgressTracker(), []string{src1, src2, src3}, destDir, "copyBatch2", opts, nil))

		assert.Equal(t, "one", readConflictTestFile(t, filepath.Join(destDir, "a.txt")))
		assert.Equal(t, "three", readConflictTestFile(t, filepath.Join(destDir, "a (1).txt")))
		entries, err := os.ReadDir(destDir)
		require.NoError(t, err)
		assert.Len(t, entries, 2)
	})
}

func TestCopyFiles_RemovedBytesCallback(t *testing.T) {
	t.Run("file replace", func(t *testing.T) {
		root := t.TempDir()
		src := filepath.Join(root, "src", "a.txt")
		destDir := filepath.Join(root, "dest")
		writeConflictTestFile(t, src, "new")
		writeConflictTestFile(t, filepath.Join(destDir, "a.txt"), "old content")

		var copyBytes, removedBytes int64
		opts := ConflictOptions{Default: ConflictReplace}
		err := CopyFiles(NewProgressTracker(), []string{src}, destDir, "copyRemoved1", opts, func(cb, rb int64) error {
			copyBytes = cb
			removedBytes = rb
			return nil
		})
		require.NoError(t, err)
		assert.Equal(t, int64(len("new")), copyBytes)
		assert.Equal(t, int64(len("old content")), removedBytes)
	})

	t.Run("folder replace recursive", func(t *testing.T) {
		root := t.TempDir()
		src := filepath.Join(root, "src", "folder")
		destDir := filepath.Join(root, "dest")
		dest := filepath.Join(destDir, "folder")
		writeConflictTestFile(t, filepath.Join(src, "a.txt"), "new a")
		writeConflictTestFile(t, filepath.Join(src, "b.txt"), "new b")
		writeConflictTestFile(t, filepath.Join(src, "sub", "c.txt"), "new c")
		writeConflictTestFile(t, filepath.Join(dest, "a.txt"), "oldaaaa")
		writeConflictTestFile(t, filepath.Join(dest, "keep.txt"), "keepkeep")
		writeConflictTestFile(t, filepath.Join(dest, "sub", "c.txt"), "oldcc")
		writeConflictTestFile(t, filepath.Join(dest, "sub", "d.txt"), "olddd")

		var copyBytes, removedBytes int64
		opts := ConflictOptions{Default: ConflictReplace}
		err := CopyFiles(NewProgressTracker(), []string{src}, destDir, "copyRemoved2", opts, func(cb, rb int64) error {
			copyBytes = cb
			removedBytes = rb
			return nil
		})
		require.NoError(t, err)
		assert.Equal(t, int64(len("new a")+len("new b")+len("new c")), copyBytes)
		assert.Equal(t, int64(len("oldaaaa")+len("oldcc")), removedBytes)
	})
}

func TestCopyFiles_FolderKeepBothRenamesFolder(t *testing.T) {
	root := t.TempDir()
	src := filepath.Join(root, "src", "folder")
	destDir := filepath.Join(root, "dest")
	dest := filepath.Join(destDir, "folder")

	writeConflictTestFile(t, filepath.Join(src, "a.txt"), "new")
	writeConflictTestFile(t, filepath.Join(dest, "a.txt"), "old")

	opts := ConflictOptions{Default: ConflictKeepBoth}
	require.NoError(t, CopyFiles(NewProgressTracker(), []string{src}, destDir, "copy5", opts, nil))

	assert.Equal(t, "old", readConflictTestFile(t, filepath.Join(dest, "a.txt")))
	assert.Equal(t, "new", readConflictTestFile(t, filepath.Join(destDir, "folder (1)", "a.txt")))
}

func TestCopyFiles_FolderSkip(t *testing.T) {
	root := t.TempDir()
	src := filepath.Join(root, "src", "folder")
	destDir := filepath.Join(root, "dest")
	dest := filepath.Join(destDir, "folder")

	writeConflictTestFile(t, filepath.Join(src, "a.txt"), "new")
	writeConflictTestFile(t, filepath.Join(dest, "a.txt"), "old")

	opts := ConflictOptions{Default: ConflictSkip}
	require.NoError(t, CopyFiles(NewProgressTracker(), []string{src}, destDir, "copy6", opts, nil))

	assert.Equal(t, "old", readConflictTestFile(t, filepath.Join(dest, "a.txt")))
	_, err := os.Stat(filepath.Join(destDir, "folder (1)"))
	assert.True(t, os.IsNotExist(err))
	assert.Equal(t, "new", readConflictTestFile(t, filepath.Join(src, "a.txt")))
}

func TestCopyFiles_SameDirReplaceKeepsSource(t *testing.T) {
	root := t.TempDir()
	dir := filepath.Join(root, "same")
	src := filepath.Join(dir, "a.txt")
	writeConflictTestFile(t, src, "content")

	opts := ConflictOptions{Decisions: map[string]ConflictAction{src: ConflictReplace}}
	require.NoError(t, CopyFiles(NewProgressTracker(), []string{src}, dir, "copy7", opts, nil))

	assert.Equal(t, "content", readConflictTestFile(t, src))
	assert.Equal(t, "content", readConflictTestFile(t, filepath.Join(dir, "a (1).txt")))
}

func TestCopyFiles_RollbackPreservesPreexistingDestination(t *testing.T) {
	root := t.TempDir()
	srcDir := filepath.Join(root, "src")
	destDir := filepath.Join(root, "dest")

	srcFolder := filepath.Join(srcDir, "folder")
	writeConflictTestFile(t, filepath.Join(srcFolder, "new.txt"), "merged new")
	writeConflictTestFile(t, filepath.Join(destDir, "folder", "old.txt"), "keep old")

	srcFresh := filepath.Join(srcDir, "fresh.txt")
	writeConflictTestFile(t, srcFresh, "fresh content")

	srcExisting := filepath.Join(srcDir, "existing.txt")
	writeConflictTestFile(t, srcExisting, "new existing")
	writeConflictTestFile(t, filepath.Join(destDir, "existing.txt"), "old existing")

	srcBoom := filepath.Join(srcDir, "boom.txt")
	writeConflictTestFile(t, srcBoom, "boom")

	opts := ConflictOptions{Decisions: map[string]ConflictAction{
		srcExisting: ConflictKeepBoth,
	}}
	err := CopyFiles(NewProgressTracker(), []string{srcFolder, srcFresh, srcExisting, srcBoom}, destDir, "copyRollback", opts, func(copyBytes, removedBytes int64) error {
		require.NoError(t, os.Remove(srcBoom))
		return nil
	})
	require.Error(t, err)

	assert.Equal(t, "keep old", readConflictTestFile(t, filepath.Join(destDir, "folder", "old.txt")))
	assert.Equal(t, "old existing", readConflictTestFile(t, filepath.Join(destDir, "existing.txt")))
	_, err = os.Stat(filepath.Join(destDir, "fresh.txt"))
	assert.True(t, os.IsNotExist(err))
	_, err = os.Stat(filepath.Join(destDir, "existing (1).txt"))
	assert.True(t, os.IsNotExist(err))
}
