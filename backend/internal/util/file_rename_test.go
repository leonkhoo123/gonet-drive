package util

import (
	"os"
	"path/filepath"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestRenameFile_AllowsConsecutiveDotsInName(t *testing.T) {
	root := t.TempDir()
	source := filepath.Join(root, "my..file.txt")
	require.NoError(t, os.WriteFile(source, []byte("content"), 0o644))

	require.NoError(t, RenameFile(source, "foo..bar.txt"))
	assert.NoFileExists(t, source)
	content, err := os.ReadFile(filepath.Join(root, "foo..bar.txt"))
	require.NoError(t, err)
	assert.Equal(t, "content", string(content))
}

func TestRenameFile_RejectsTraversalAndMultipleComponents(t *testing.T) {
	root := t.TempDir()
	source := filepath.Join(root, "source.txt")
	require.NoError(t, os.WriteFile(source, []byte("content"), 0o644))

	for _, newName := range []string{"../outside.txt", "subdir/file.txt", ".", ".."} {
		assert.Error(t, RenameFile(source, newName), "new name %q must be rejected", newName)
	}
	assert.FileExists(t, source)
}
