package service

import (
	"fmt"
	"io/fs"
	"os"
	"path"
	"path/filepath"
	"time"

	"go-file-server/internal/config"
	"go-file-server/internal/util"
)

type PropertiesReq struct {
	Sources []string `json:"sources" binding:"required"`
}

type PropertiesContains struct {
	Files   int `json:"files"`
	Folders int `json:"folders"`
}

type PropertiesResponse struct {
	Type           string             `json:"type"` // "file", "directory", or "multiple"
	Name           *string            `json:"name"` // null if multiple
	Location       string             `json:"location"`
	TotalSizeBytes int64              `json:"totalSizeBytes"`
	Contains       PropertiesContains `json:"contains"`
	CreatedAt      *time.Time         `json:"createdAt"`
	ModifiedAt     *time.Time         `json:"modifiedAt"`
	AccessedAt     *time.Time         `json:"accessedAt"`
}

func GetFileProperties(req PropertiesReq, cfg *config.CloudConfig) (*PropertiesResponse, error) {
	safeSources, err := util.SanitizeRepoPaths(cfg.Server.FileRoot, req.Sources)
	if err != nil {
		return nil, err
	}

	if len(safeSources) == 0 {
		return nil, fmt.Errorf("no sources provided")
	}

	res := &PropertiesResponse{
		Contains: PropertiesContains{},
	}

	// Calculate location based on the original request paths
	relParentDir := filepath.Dir(req.Sources[0])
	res.Location = relParentDir

	for _, src := range req.Sources {
		if filepath.Dir(src) != relParentDir {
			res.Location = "Multiple Locations"
			break
		}
	}

	if len(safeSources) == 1 {
		safePath := safeSources[0]
		info, err := os.Stat(safePath)
		if err != nil {
			return nil, err
		}

		name := info.Name()
		res.Name = &name

		if info.IsDir() {
			res.Type = "directory"
		} else {
			res.Type = "file"
		}

		modTime := info.ModTime()
		res.ModifiedAt = &modTime

		if info.IsDir() {
			size, files, folders := getDirStats(safePath)
			res.TotalSizeBytes = size
			res.Contains.Files = files
			res.Contains.Folders = folders
		} else {
			res.TotalSizeBytes = info.Size()
		}
	} else {
		res.Type = "multiple"
		res.Name = nil

		for _, safePath := range safeSources {
			info, err := os.Stat(safePath)
			if err != nil {
				return nil, err
			}

			if info.IsDir() {
				size, files, folders := getDirStats(safePath)
				res.TotalSizeBytes += size
				res.Contains.Files += files
				res.Contains.Folders += folders + 1
			} else {
				res.TotalSizeBytes += info.Size()
				res.Contains.Files += 1
			}
		}
	}

	return res, nil
}

func getDirStats(dirPath string) (size int64, files int, folders int) {
	filepath.Walk(dirPath, func(path string, info os.FileInfo, err error) error {
		if err != nil {
			return nil
		}
		if path == dirPath {
			return nil
		}
		if info.IsDir() {
			folders++
		} else {
			files++
			size += info.Size()
		}
		return nil
	})
	return
}

// GetShareFileProperties calculates metadata and recursive statistics entirely
// within the current share scope. Internal reserve/bin directories are excluded
// for ordinary shares. A bin-rooted share is walked from its authorized root,
// so it cannot count sibling bin entries or the rest of the repository.
func GetShareFileProperties(req PropertiesReq, cfg *config.CloudConfig, input ShareScope) (*PropertiesResponse, error) {
	resolved, err := resolveShareScope(cfg, input)
	if err != nil {
		return nil, err
	}
	if err := resolved.authorize(shareOpListOrProperties); err != nil {
		return nil, err
	}
	if len(req.Sources) == 0 {
		return nil, fmt.Errorf("no sources provided")
	}

	targets := make([]*SharePath, 0, len(req.Sources))
	for _, source := range req.Sources {
		target, err := resolved.resolveRequestTarget(source, false)
		if err != nil {
			return nil, err
		}
		targets = append(targets, target)
	}

	res := &PropertiesResponse{}
	firstLocation := shareParentLocation(resolved.authorizedPath, targets[0].ClientPath)
	res.Location = firstLocation
	for _, target := range targets[1:] {
		if shareParentLocation(resolved.authorizedPath, target.ClientPath) != firstLocation {
			res.Location = "Multiple Locations"
			break
		}
	}

	if len(targets) == 1 {
		target := targets[0]
		info := target.Info
		name := info.Name()
		res.Name = &name
		if info.IsDir() {
			res.Type = "directory"
			res.TotalSizeBytes, res.Contains.Files, res.Contains.Folders, err = getShareDirStats(resolved, target)
			if err != nil {
				return nil, err
			}
		} else {
			res.Type = "file"
			res.TotalSizeBytes = info.Size()
		}
		modTime := info.ModTime()
		res.ModifiedAt = &modTime
		return res, nil
	}

	res.Type = "multiple"
	for _, target := range targets {
		info := target.Info
		if info.IsDir() {
			size, files, folders, err := getShareDirStats(resolved, target)
			if err != nil {
				return nil, err
			}
			res.TotalSizeBytes += size
			res.Contains.Files += files
			res.Contains.Folders += folders + 1
		} else {
			res.TotalSizeBytes += info.Size()
			res.Contains.Files++
		}
	}
	return res, nil
}

func shareParentLocation(authorizedPath, clientPath string) string {
	displayPath := shareDisplayPath(authorizedPath, clientPath)
	if displayPath == "/" {
		return "/"
	}
	parent := path.Dir(displayPath)
	if parent == "." || parent == "/" {
		return "/"
	}
	return parent
}

func getShareDirStats(scope *resolvedShareScope, target *SharePath) (int64, int, int, error) {
	rooted, err := shareRootedFS(scope)
	if err != nil {
		return 0, 0, 0, err
	}
	defer rooted.Close()
	relative, err := rooted.RelativeFromReal(target.RealPath)
	if err != nil {
		return 0, 0, 0, err
	}

	var size int64
	var files, folders int
	err = fs.WalkDir(rooted.FS(), relative, func(walkPath string, entry fs.DirEntry, walkErr error) error {
		if walkErr != nil {
			return nil
		}
		if walkPath == relative {
			return nil
		}
		if entry.Name() == util.CloudReserveDirName || entry.Name() == util.CloudDeleteDirName {
			if entry.IsDir() {
				return fs.SkipDir
			}
			return nil
		}
		info, infoErr := entry.Info()
		if infoErr != nil {
			return nil
		}
		if entry.IsDir() {
			folders++
			return nil
		}
		// WalkDir does not follow symlinks. Counting the link itself matches
		// listing's non-following behavior and cannot disclose an external target.
		files++
		size += info.Size()
		return nil
	})
	if err != nil {
		return 0, 0, 0, err
	}
	return size, files, folders, nil
}
