package service

import (
	"fmt"
	"os"
	"path"
	"path/filepath"

	"go-file-server/internal/config"
	"go-file-server/internal/logger"
	"go-file-server/internal/state"
	"go-file-server/internal/storage"
	"go-file-server/internal/util"
)

type preparedShareMutation struct {
	scope      *resolvedShareScope
	sourceRels []string
	destRel    string
}

func (scope *resolvedShareScope) openRoot() (*os.Root, error) {
	if !scope.rootInfo.IsDir() {
		return nil, shareForbidden("the authorized share root is not a directory")
	}
	root, err := os.OpenRoot(scope.authorizedRealRoot)
	if err != nil {
		return nil, shareForbidden("failed to open the authorized share root safely")
	}
	return root, nil
}

func validateShareName(name string) (string, error) {
	if !util.IsSafePathComponent(name) {
		return "", shareForbidden("invalid filename")
	}
	if name == util.CloudReserveDirName || name == util.CloudDeleteDirName {
		return "", shareForbidden("reserved system filename")
	}
	return name, nil
}

func joinRootRelative(parent, name string) string {
	if parent == "" || parent == "." {
		return name
	}
	return path.Join(parent, name)
}

func isExplicitPhysicalRootPath(scope *resolvedShareScope, requestedPath string) bool {
	if !filepath.IsAbs(requestedPath) {
		return false
	}
	clean := filepath.Clean(requestedPath)
	absRepoRoot, absErr := util.CanonicalRepoRoot(scope.cfg.Server.FileRoot)
	if absErr != nil {
		return false
	}
	return clean == absRepoRoot ||
		clean == scope.realRepoRoot ||
		clean == scope.authorizedLexicalRoot ||
		clean == scope.authorizedRealRoot ||
		clean == scope.reserveRealRoot ||
		clean == scope.binRealRoot
}

func rejectProtectedMutationRequest(scope *resolvedShareScope, requestedPath string) error {
	if isExplicitPhysicalRootPath(scope, requestedPath) {
		return shareForbidden("repository and internal roots cannot be modified through a share")
	}
	if isRawShareRootRequest(scope.authorizedPath, requestedPath) {
		return shareForbidden("the authorized share root cannot be deleted, renamed, copied, or moved")
	}
	return nil
}

func prepareShareSources(scope *resolvedShareScope, requests []string) ([]*SharePath, []string, error) {
	if len(requests) == 0 {
		return nil, nil, fmt.Errorf("no sources provided")
	}
	targets := make([]*SharePath, 0, len(requests))
	rels := make([]string, 0, len(requests))
	for _, request := range requests {
		if err := rejectProtectedMutationRequest(scope, request); err != nil {
			return nil, nil, err
		}
		target, err := scope.resolveRequestTarget(request, false)
		if err != nil {
			return nil, nil, err
		}
		if err := scope.rejectProtectedSource(target); err != nil {
			return nil, nil, err
		}
		targets = append(targets, target)
		rels = append(rels, target.RelativePath)
	}
	return targets, rels, nil
}

func prepareShareCopyOrMove(cfg *config.CloudConfig, input ShareScope, requests []string, destRequest string, operation shareOperation) (*preparedShareMutation, error) {
	resolved, err := resolveShareScope(cfg, input)
	if err != nil {
		return nil, err
	}
	if err := resolved.authorize(operation); err != nil {
		return nil, err
	}
	if isExplicitPhysicalRootPath(resolved, destRequest) {
		return nil, shareForbidden("repository and internal roots cannot be used as mutation destinations")
	}
	destTarget, err := resolved.resolveRequestTarget(destRequest, true)
	if err != nil {
		return nil, err
	}
	if destTarget.Info != nil && !destTarget.Info.IsDir() {
		return nil, fmt.Errorf("destination is not a directory")
	}

	sourceTargets, sourceRels, err := prepareShareSources(resolved, requests)
	if err != nil {
		return nil, err
	}
	for _, source := range sourceTargets {
		if source.Info != nil && source.Info.IsDir() && isPathWithinRoot(source.RealPath, destTarget.RealPath) {
			return nil, shareForbidden("cannot copy or move a directory into itself or one of its descendants")
		}
		if operation == shareOpMove && path.Clean(path.Dir(source.RelativePath)) == path.Clean(destTarget.RelativePath) {
			return nil, fmt.Errorf("cannot move items to the same directory")
		}
	}

	root, err := resolved.openRoot()
	if err != nil {
		return nil, err
	}
	defer root.Close()
	for _, sourceRel := range sourceRels {
		if err := validateRootedSourceTree(resolved, root, sourceRel); err != nil {
			return nil, err
		}
	}

	destRel, err := shareTargetOperationRel(resolved, destTarget)
	if err != nil {
		return nil, err
	}
	return &preparedShareMutation{
		scope:      resolved,
		sourceRels: sourceRels,
		destRel:    destRel,
	}, nil
}

func ShareCreateFolder(req CreateFolderReq, cfg *config.CloudConfig, input ShareScope) error {
	logger.L.Debug("share create folder requested", "opId", req.OpID, "dir", req.Dir, "folderName", req.FolderName)
	resolved, err := resolveShareScope(cfg, input)
	if err != nil {
		return err
	}
	if err := resolved.authorize(shareOpCreateFolder); err != nil {
		return err
	}
	if isExplicitPhysicalRootPath(resolved, req.Dir) {
		return shareForbidden("repository and internal roots cannot be used as mutation destinations")
	}
	target, err := resolved.resolveRequestTarget(req.Dir, true)
	if err != nil {
		return err
	}
	if target.Info != nil && !target.Info.IsDir() {
		return fmt.Errorf("destination is not a directory")
	}
	folderName, err := validateShareName(req.FolderName)
	if err != nil {
		return err
	}

	root, err := resolved.openRoot()
	if err != nil {
		return err
	}
	defer root.Close()
	targetRel, err := shareTargetOperationRel(resolved, target)
	if err != nil {
		return err
	}
	if targetRel != "." {
		if err := root.MkdirAll(targetRel, 0o755); err != nil {
			return fmt.Errorf("failed to create parent directories: %w", err)
		}
	}
	newFolderRel := joinRootRelative(targetRel, folderName)
	exists, err := existingRootedDestination(resolved, root, newFolderRel)
	if err != nil {
		return err
	}
	if exists {
		return fmt.Errorf("folder already exists")
	}
	if err := root.Mkdir(newFolderRel, 0o755); err != nil {
		return fmt.Errorf("failed to create folder: %w", err)
	}
	return nil
}

func ShareRenameFile(req RenameReq, cfg *config.CloudConfig, input ShareScope) error {
	logger.L.Debug("share rename file requested", "opId", req.OpID, "source", req.Source, "newName", req.NewName)
	resolved, err := resolveShareScope(cfg, input)
	if err != nil {
		return err
	}
	if err := resolved.authorize(shareOpRename); err != nil {
		return err
	}
	if err := rejectProtectedMutationRequest(resolved, req.Source); err != nil {
		return err
	}
	target, err := resolved.resolveRequestTarget(req.Source, false)
	if err != nil {
		return err
	}
	if err := resolved.rejectProtectedSource(target); err != nil {
		return err
	}
	newName, err := validateShareName(req.NewName)
	if err != nil {
		return err
	}

	root, err := resolved.openRoot()
	if err != nil {
		return err
	}
	defer root.Close()
	sourceRel, err := shareNoFollowOperationRel(resolved, target.RelativePath)
	if err != nil {
		return err
	}
	newRel := joinRootRelative(path.Dir(sourceRel), newName)
	exists, err := existingRootedDestination(resolved, root, newRel)
	if err != nil {
		return err
	}
	if exists {
		return fmt.Errorf("file name already exists")
	}
	if err := root.Rename(sourceRel, newRel); err != nil {
		return fmt.Errorf("failed to rename file: %w", err)
	}
	return nil
}

func ShareDeletePermanentFiles(req DeleteReq, cfg *config.CloudConfig, input ShareScope, requestID string, username string) error {
	return shareDeleteFiles(req, cfg, input, requestID, username, true)
}

func ShareDeleteFiles(req DeleteReq, cfg *config.CloudConfig, input ShareScope, requestID string, username string) error {
	return shareDeleteFiles(req, cfg, input, requestID, username, false)
}

func shareDeleteFiles(req DeleteReq, cfg *config.CloudConfig, input ShareScope, requestID string, username string, permanent bool) error {
	logger.L.Debug("share delete files requested", "opId", req.OpID, "sources", req.Sources, "permanent", permanent)
	resolved, err := resolveShareScope(cfg, input)
	if err != nil {
		return err
	}
	operation := shareOpSoftDelete
	opType := "delete"
	if permanent {
		operation = shareOpPermanentDelete
		opType = "delete_permanent"
	}
	if err := resolved.authorize(operation); err != nil {
		return err
	}
	_, sourceRels, err := prepareShareSources(resolved, req.Sources)
	if err != nil {
		return err
	}

	opID := req.OpID
	if opID == "" {
		opID = util.GenerateOpID()
	}
	state.SetOperationOwner(opID, username)
	opName := getOpName(opType, req.Sources, "")
	tracker := util.NewProgressTracker()
	tracker.TotalFiles = len(sourceRels)
	state.SetProgress(opID, tracker)

	submitAsyncJob(opID, opType, opName, tracker, false, "", requestID, username, func(t *util.ProgressTracker) error {
		current, err := resolveShareScope(cfg, input)
		if err != nil {
			return err
		}
		if err := current.authorize(operation); err != nil {
			return err
		}
		_, currentRels, err := prepareShareSources(current, req.Sources)
		if err != nil {
			return err
		}
		if permanent {
			root, err := current.openRoot()
			if err != nil {
				return err
			}
			defer root.Close()
			return deleteRootedPaths(root, currentRels, t, func(deletedSize int64) {
				storage.SubtractUsage(deletedSize)
			})
		}
		return softDeleteSharePaths(current, currentRels, t)
	})
	return nil
}

func ShareCopyFiles(req CopyReq, cfg *config.CloudConfig, input ShareScope, requestID string, username string) error {
	return shareCopyOrMove(req, cfg, input, requestID, username, false)
}

func ShareMoveFiles(req MoveReq, cfg *config.CloudConfig, input ShareScope, requestID string, username string) error {
	return shareCopyOrMove(CopyReq{OpID: req.OpID, Sources: req.Sources, DestDir: req.DestDir}, cfg, input, requestID, username, true)
}

func shareCopyOrMove(req CopyReq, cfg *config.CloudConfig, input ShareScope, requestID string, username string, move bool) error {
	operation := shareOpCopy
	opType := "copy"
	if move {
		operation = shareOpMove
		opType = "move"
	}
	prepared, err := prepareShareCopyOrMove(cfg, input, req.Sources, req.DestDir, operation)
	if err != nil {
		return err
	}

	opID := req.OpID
	if opID == "" {
		opID = util.GenerateOpID()
	}
	state.SetOperationOwner(opID, username)
	opName := getOpName(opType, req.Sources, req.DestDir)
	tracker := util.NewProgressTracker()
	tracker.TotalFiles = len(prepared.sourceRels)
	state.SetProgress(opID, tracker)

	submitAsyncJob(opID, opType, opName, tracker, !move, req.DestDir, requestID, username, func(t *util.ProgressTracker) error {
		currentPrepared, err := prepareShareCopyOrMove(cfg, input, req.Sources, req.DestDir, operation)
		if err != nil {
			return err
		}
		root, err := currentPrepared.scope.openRoot()
		if err != nil {
			return err
		}
		defer root.Close()

		if move {
			return moveRootedPaths(currentPrepared.scope, root, currentPrepared.sourceRels, currentPrepared.destRel, t, opID)
		}
		var reservedSize int64
		err = copyRootedPaths(currentPrepared.scope, root, currentPrepared.sourceRels, currentPrepared.destRel, t, opID, func(totalSize int64) error {
			if config.AppCloudConfig != nil {
				if err := storage.HasSufficientStorage(config.AppCloudConfig.StorageLimit, totalSize); err != nil {
					return fmt.Errorf("storage limit exceeded")
				}
			}
			storage.AddUsage(totalSize)
			reservedSize = totalSize
			return nil
		})
		if err != nil {
			storage.SubtractUsage(reservedSize)
		}
		return err
	})
	return nil
}
