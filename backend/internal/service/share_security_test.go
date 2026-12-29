package service

import (
	"os"
	"path/filepath"
	"testing"

	"go-file-server/internal/config"
	"go-file-server/internal/util"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func directShareConfig(t *testing.T) *config.CloudConfig {
	t.Helper()
	root := t.TempDir()
	require.NoError(t, os.MkdirAll(filepath.Join(root, "shared", "nested"), 0o755))
	require.NoError(t, os.WriteFile(filepath.Join(root, "root-marker.txt"), []byte("repository"), 0o644))
	require.NoError(t, os.WriteFile(filepath.Join(root, "shared", "child.txt"), []byte("child"), 0o644))
	return &config.CloudConfig{Server: config.ServerConfig{FileRoot: root}}
}

func TestShareMutationServices_RejectAuthorizedRoot(t *testing.T) {
	cfg := directShareConfig(t)
	scope := ShareScope{AuthorizedPath: "/", Authority: "modify"}

	operations := map[string]func() error{
		"permanent delete": func() error {
			return ShareDeletePermanentFiles(DeleteReq{Sources: []string{"/"}}, cfg, scope, "", "test")
		},
		"soft delete": func() error {
			return ShareDeleteFiles(DeleteReq{Sources: []string{""}}, cfg, scope, "", "test")
		},
		"rename": func() error {
			return ShareRenameFile(RenameReq{Source: "/", NewName: "renamed"}, cfg, scope)
		},
		"copy": func() error {
			return ShareCopyFiles(CopyReq{Sources: []string{"."}, DestDir: "shared/nested"}, cfg, scope, "", "test")
		},
		"move": func() error {
			return ShareMoveFiles(MoveReq{Sources: []string{"."}, DestDir: "shared/nested"}, cfg, scope, "", "test")
		},
	}
	for name, operation := range operations {
		t.Run(name, func(t *testing.T) {
			err := operation()
			assert.ErrorIs(t, err, ErrShareForbidden)
		})
	}
	assert.FileExists(t, filepath.Join(cfg.Server.FileRoot, "root-marker.txt"))
	assert.FileExists(t, filepath.Join(cfg.Server.FileRoot, "shared", "child.txt"))

	// The guard also applies when callers pass the stored root path or its
	// absolute physical form instead of the conventional "/" request.
	ordinaryScope := ShareScope{AuthorizedPath: "shared", Authority: "modify"}
	for _, source := range []string{"shared", filepath.Join(cfg.Server.FileRoot, "shared")} {
		err := ShareRenameFile(RenameReq{Source: source, NewName: "renamed"}, cfg, ordinaryScope)
		assert.ErrorIs(t, err, ErrShareForbidden)
	}
	assert.FileExists(t, filepath.Join(cfg.Server.FileRoot, "shared", "child.txt"))
}

func TestShareMutationServices_RejectSymlinkEscapeAndInternalStorage(t *testing.T) {
	cfg := directShareConfig(t)
	scope := ShareScope{AuthorizedPath: "shared", Authority: "modify"}
	sharedRoot := filepath.Join(cfg.Server.FileRoot, "shared")
	outside := t.TempDir()
	outsideFile := filepath.Join(outside, "secret.txt")
	require.NoError(t, os.WriteFile(outsideFile, []byte("outside"), 0o644))
	require.NoError(t, os.Symlink(outsideFile, filepath.Join(sharedRoot, "escape.txt")))

	err := ShareRenameFile(RenameReq{Source: "escape.txt", NewName: "renamed.txt"}, cfg, scope)
	assert.ErrorIs(t, err, ErrShareForbidden)
	assert.FileExists(t, outsideFile)

	ordinaryRootScope := ShareScope{AuthorizedPath: "/", Authority: "view"}
	bin := os.MkdirAll(filepath.Join(cfg.Server.FileRoot, ".cloud_reserve", ".cloud_delete"), 0o755)
	require.NoError(t, bin)
	require.NoError(t, os.WriteFile(filepath.Join(cfg.Server.FileRoot, ".cloud_reserve", ".cloud_delete", "secret.txt"), []byte("bin"), 0o644))
	_, err = ResolveSharePath(cfg, ordinaryRootScope, ".cloud_delete/secret.txt", false)
	assert.ErrorIs(t, err, ErrShareForbidden)
}

func TestShareMutationServices_EnforceRecycleBinPolicy(t *testing.T) {
	cfg := directShareConfig(t)
	bin := filepath.Join(cfg.Server.FileRoot, ".cloud_reserve", ".cloud_delete")
	require.NoError(t, os.MkdirAll(filepath.Join(bin, "nested"), 0o755))
	require.NoError(t, os.WriteFile(filepath.Join(bin, "child.txt"), []byte("bin child"), 0o644))
	scope := ShareScope{AuthorizedPath: "/.cloud_delete", Authority: "modify"}

	operations := map[string]func() error{
		"create": func() error {
			return ShareCreateFolder(CreateFolderReq{Dir: "", FolderName: "created"}, cfg, scope)
		},
		"rename": func() error {
			return ShareRenameFile(RenameReq{Source: "child.txt", NewName: "renamed.txt"}, cfg, scope)
		},
		"copy": func() error {
			return ShareCopyFiles(CopyReq{Sources: []string{"child.txt"}, DestDir: "nested"}, cfg, scope, "", "test")
		},
		"move": func() error {
			return ShareMoveFiles(MoveReq{Sources: []string{"child.txt"}, DestDir: "nested"}, cfg, scope, "", "test")
		},
		"soft delete": func() error {
			return ShareDeleteFiles(DeleteReq{Sources: []string{"child.txt"}}, cfg, scope, "", "test")
		},
	}
	for name, operation := range operations {
		t.Run(name, func(t *testing.T) {
			assert.ErrorIs(t, operation(), ErrShareForbidden)
		})
	}

	viewScope := ShareScope{AuthorizedPath: "/.cloud_delete", Authority: "view"}
	assert.ErrorIs(t, ShareDeletePermanentFiles(DeleteReq{Sources: []string{"child.txt"}}, cfg, viewScope, "", "test"), ErrShareForbidden)
	assert.FileExists(t, filepath.Join(bin, "child.txt"))
	assert.NoDirExists(t, filepath.Join(bin, "created"))
}

func TestShareMutationServices_SourceValidationAllowsBinRootedShareContent(t *testing.T) {
	cfg := directShareConfig(t)
	bin := filepath.Join(cfg.Server.FileRoot, ".cloud_reserve", ".cloud_delete")
	require.NoError(t, os.MkdirAll(filepath.Join(bin, "folder"), 0o755))
	require.NoError(t, os.WriteFile(filepath.Join(bin, "folder", "item.txt"), []byte("bin item"), 0o644))

	resolved, err := resolveShareScope(cfg, ShareScope{AuthorizedPath: "/.cloud_delete", Authority: "modify"})
	require.NoError(t, err)
	fs, err := shareRootedFS(resolved)
	require.NoError(t, err)
	defer fs.Close()
	require.NoError(t, fs.ValidateSourceTree("folder"))

	// Ordinary shares still reject reserve/bin source escapes.
	ordinaryCfg := directShareConfig(t)
	ordinaryBin := filepath.Join(ordinaryCfg.Server.FileRoot, ".cloud_reserve", ".cloud_delete")
	require.NoError(t, os.MkdirAll(ordinaryBin, 0o755))
	require.NoError(t, os.WriteFile(filepath.Join(ordinaryBin, "secret.txt"), []byte("secret"), 0o644))
	require.NoError(t, os.Symlink(ordinaryBin, filepath.Join(ordinaryCfg.Server.FileRoot, "shared", "bin-link")))

	ordinaryResolved, err := resolveShareScope(ordinaryCfg, ShareScope{AuthorizedPath: "shared", Authority: "modify"})
	require.NoError(t, err)
	ordinaryFS, err := shareRootedFS(ordinaryResolved)
	require.NoError(t, err)
	defer ordinaryFS.Close()

	err = ordinaryFS.ValidateSourceTree("bin-link")
	require.Error(t, err)
	assert.ErrorIs(t, err, ErrShareForbidden)
	assert.ErrorIs(t, err, util.ErrPolicy)
}
