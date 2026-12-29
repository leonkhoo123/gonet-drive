package service

import (
	"fmt"
	"os"
	"path"
	"path/filepath"

	"go-file-server/internal/util"
)

// softDeleteSharePaths renames share-scoped entries into the repository
// recycle bin. It is intentionally share-specific for no-follow source
// handling and recycle-bin policy, while using the shared rooted primitives
// for unique naming and the rename itself.
func softDeleteSharePaths(scope *resolvedShareScope, relatives []string, tracker *util.ProgressTracker) error {
	shareFS, err := shareRootedFS(scope)
	if err != nil {
		return err
	}
	defer shareFS.Close()

	repoFS, err := util.OpenRootedFS(scope.realRepoRoot, util.RootedFSOptions{})
	if err != nil {
		return shareForbidden("failed to open the repository root safely")
	}
	defer repoFS.Close()

	binRel := util.CloudReserveDirName + "/" + util.CloudDeleteDirName
	if err := repoFS.MkdirAll(binRel, 0o755); err != nil {
		return fmt.Errorf("failed to create recycle bin: %w", err)
	}

	for _, sourceRel := range relatives {
		operationRel, err := shareFS.NoFollowRelative(sourceRel)
		if err != nil {
			return err
		}
		actualSource := filepath.Join(scope.authorizedRealRoot, filepath.FromSlash(operationRel))
		sourceRepoRel, err := filepath.Rel(scope.realRepoRoot, actualSource)
		if err != nil || sourceRepoRel == "." {
			return shareForbidden("source resolves to the repository root")
		}
		sourceRepoRel = filepath.ToSlash(sourceRepoRel)
		if _, err := repoFS.Lstat(sourceRepoRel); err != nil {
			if os.IsNotExist(err) {
				continue
			}
			return fmt.Errorf("failed to inspect source for deletion: %w", err)
		}

		destRel := joinRootRelative(binRel, path.Base(sourceRepoRel))
		if _, err := repoFS.Lstat(destRel); err == nil {
			destRel, err = repoFS.UniquePath(destRel, util.UniqueSpaced)
			if err != nil {
				return err
			}
		} else if !os.IsNotExist(err) {
			return err
		}
		if err := repoFS.Rename(sourceRepoRel, destRel); err != nil {
			return fmt.Errorf("failed to move source to recycle bin: %w", err)
		}
		if tracker != nil {
			tracker.FileCompleted()
		}
	}
	return nil
}
