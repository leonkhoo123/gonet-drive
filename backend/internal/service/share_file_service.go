package service

import (
	"archive/zip"
	"fmt"
	"io"
	"io/fs"
	"net/http"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"time"

	"go-file-server/internal/config"
	"go-file-server/internal/httpx"
	"go-file-server/internal/logger"
	"go-file-server/internal/storage"
	"go-file-server/internal/util"

	"github.com/gin-gonic/gin"
)

// ShareFileList lists files and directories within the current database share
// scope. The same scope resolver is used by all mutations and content reads.
func ShareFileList(c *gin.Context, cfg *config.CloudConfig, input ShareScope) {
	resolved, err := resolveShareScope(cfg, input)
	if err != nil {
		RespondSharePathError(c, err)
		return
	}
	if err := resolved.authorize(shareOpListOrProperties); err != nil {
		RespondSharePathError(c, err)
		return
	}

	requestedPath := c.Query("path")
	target, err := resolved.resolveRequestTarget(requestedPath, false)
	if err != nil {
		RespondSharePathError(c, err)
		return
	}

	fullPath := target.RealPath
	displayPath := shareDisplayPath(resolved.authorizedPath, target.ClientPath)
	shareRoot := resolved.authorizedPath
	allowRecycleBin := resolved.binRooted
	allowedRoot := resolved.authorizedRealRoot

	sortBy := c.DefaultQuery("sort", "name")
	order := c.DefaultQuery("order", "asc")
	showHidden := c.DefaultQuery("showHidden", "false") == "true"

	isSingleFile := target.Info != nil && !target.Info.IsDir()
	entries, err := os.ReadDir(fullPath)
	if err != nil {
		info, statErr := os.Stat(fullPath)
		if statErr == nil && !info.IsDir() {
			entries = []os.DirEntry{fs.FileInfoToDirEntry(info)}
			isSingleFile = true
		} else {
			c.AbortWithStatus(http.StatusNotFound)
			return
		}
	}

	var result []FileListItem
	var fileCount, folderCount int

	for _, e := range entries {
		// An explicitly shared file is the authorized share itself, so it must
		// remain visible and downloadable even when its dot-prefixed name is
		// hidden from ordinary directory listings.
		if !isSingleFile && !isVisibleFileListEntry(e.Name(), showHidden) {
			continue
		}

		info, infoErr := e.Info()
		if infoErr != nil || info == nil {
			continue
		}
		if e.IsDir() {
			folderCount++
		} else {
			fileCount++
		}

		itemPath := displayPath
		if !isSingleFile {
			if displayPath == "/" {
				itemPath = "/" + e.Name()
			} else {
				itemPath = displayPath + "/" + e.Name()
			}
		}

		baseURL := cfg.Server.Hostname
		if baseURL == "" {
			baseURL = util.GetBaseURL(c.Request)
		}
		prefix := "/api/share/file"
		shareID := c.GetString("share_id")
		url := ""
		mediaType := ""

		if isVideoFile(info.Name()) {
			url = buildMediaURL(baseURL, prefix+"/video/play/file", itemPath, shareID)
			mediaType = "video"
		} else if isPhotoFile(info.Name()) {
			url = buildMediaURL(baseURL, prefix+"/photo/play/file", itemPath, shareID)
			mediaType = "photo"
		} else if isMusicFile(info.Name()) {
			url = buildMediaURL(baseURL, prefix+"/music/play/file", itemPath, shareID)
			mediaType = "music"
		} else if isPdfFile(info.Name()) {
			url = buildMediaURL(baseURL, prefix+"/document/read/file", itemPath, shareID)
			mediaType = "pdf"
		} else if isTextFile(info.Name()) {
			url = buildMediaURL(baseURL, prefix+"/document/read/file", itemPath, shareID)
			mediaType = "text_documents"
		}

		item := FileListItem{
			Name:      e.Name(),
			Type:      map[bool]string{true: "dir", false: "file"}[e.IsDir()],
			Size:      info.Size(),
			Modified:  info.ModTime(),
			URL:       url,
			MediaType: mediaType,
			Path:      itemPath,
		}
		if e.IsDir() {
			item.ItemCount = directoryItemCount(cfg.Server.FileRoot, allowedRoot, filepath.Join(fullPath, e.Name()), showHidden, allowRecycleBin)
		}
		result = append(result, item)
	}

	sortMethod := ""
	ordering := "asc"
	sort.Slice(result, func(i, j int) bool {
		isDirI := result[i].Type == "dir"
		isDirJ := result[j].Type == "dir"
		if isDirI != isDirJ {
			return isDirI
		}

		var less bool
		switch sortBy {
		case "size":
			if !isDirI && !isDirJ {
				less = result[i].Size < result[j].Size
			} else {
				less = strings.ToLower(result[i].Name) < strings.ToLower(result[j].Name)
			}
			sortMethod = "size"
		case "modified":
			less = result[i].Modified.Before(result[j].Modified)
			sortMethod = "modified"
		default:
			less = strings.ToLower(result[i].Name) < strings.ToLower(result[j].Name)
			sortMethod = "name"
		}

		if order == "desc" {
			ordering = "desc"
			return !less
		}
		return less
	})

	var limit int64 = 0
	if config.AppCloudConfig != nil {
		limit = config.AppCloudConfig.StorageLimit
	}

	response := gin.H{
		"path":           displayPath,
		"sort":           sortMethod,
		"order":          ordering,
		"items":          result,
		"file_count":     fileCount,
		"folder_count":   folderCount,
		"count":          len(result),
		"is_single_file": isSingleFile,
		"is_recycle_bin": resolved.binRooted || isVirtualRecycleBinPath(target.ClientPath),
		"storage": gin.H{
			"used":  storage.GetUsage(),
			"limit": limit,
		},
		"share_root": shareRoot,
	}

	httpx.OK(c, http.StatusOK, response)
}

// ShareDownloadFiles downloads files from an ordinary share. Recycle-bin
// shares can be browsed and inspected, but their contents cannot be downloaded.
func ShareDownloadFiles(c *gin.Context, cfg *config.CloudConfig, input ShareScope) {
	resolved, err := resolveShareScope(cfg, input)
	if err != nil {
		RespondSharePathError(c, err)
		return
	}
	if err := resolved.authorize(shareOpDownload); err != nil {
		RespondSharePathError(c, err)
		return
	}

	sources := c.GetStringSlice("override_sources")
	if len(sources) == 0 {
		sources = c.QueryArray("source")
	}
	if len(sources) == 0 {
		httpx.Err(c, http.StatusBadRequest, "no sources provided")
		return
	}

	var validTargets []*SharePath
	var totalValidFiles int
	for _, source := range sources {
		target, err := resolved.resolveRequestTarget(source, false)
		if err != nil {
			if os.IsNotExist(err) {
				continue
			}
			RespondSharePathError(c, err)
			return
		}
		validTargets = append(validTargets, target)
		if target.Info.IsDir() {
			totalValidFiles += 2
		} else {
			totalValidFiles++
		}
	}
	if len(validTargets) == 0 {
		httpx.Err(c, http.StatusNotFound, "no valid files found")
		return
	}

	// Case 1: a single regular file is served directly.
	if len(validTargets) == 1 && !validTargets[0].Info.IsDir() {
		target := validTargets[0]
		c.Writer.Header().Set("X-Accel-Buffering", "no")
		c.Writer.Header().Set("Content-Type", "application/octet-stream")
		c.FileAttachment(target.RealPath, filepath.Base(target.RealPath))
		return
	}

	// Case 2: multiple files or one directory are streamed as a ZIP archive.
	serverName := "GoNet_Drive"
	if config.AppCloudConfig != nil && config.AppCloudConfig.ServiceName != "" {
		serverName = config.AppCloudConfig.ServiceName
	}
	serverName = strings.ReplaceAll(serverName, " ", "_")
	var cleanServerName strings.Builder
	for _, r := range serverName {
		if (r >= 'a' && r <= 'z') || (r >= 'A' && r <= 'Z') || (r >= '0' && r <= '9') || r == '_' || r == '-' {
			cleanServerName.WriteRune(r)
		}
	}
	if cleanServerName.Len() == 0 {
		cleanServerName.WriteString("Server")
	}

	now := time.Now()
	zipFileName := fmt.Sprintf("%s_%d_%s_download.zip", now.Format("2006_01_02"), now.Unix(), cleanServerName.String())
	c.Writer.Header().Set("Content-Type", "application/zip")
	c.Writer.Header().Set("Content-Disposition", fmt.Sprintf(`attachment; filename="%s"`, zipFileName))
	c.Writer.Header().Set("X-Accel-Buffering", "no")

	zipWriter := zip.NewWriter(c.Writer)
	defer zipWriter.Close()

	for _, target := range validTargets {
		fullPath := target.RealPath
		err := filepath.Walk(fullPath, func(path string, info os.FileInfo, walkErr error) error {
			if walkErr != nil {
				return walkErr
			}

			// Internal storage is never traversed. Recycle-bin downloads have
			// already been rejected by the scope policy.
			if info.Name() == util.CloudReserveDirName || info.Name() == util.CloudDeleteDirName {
				if info.IsDir() {
					return filepath.SkipDir
				}
				return nil
			}
			if info.Mode()&os.ModeSymlink != 0 {
				return nil
			}

			relPath, err := filepath.Rel(filepath.Dir(fullPath), path)
			if err != nil {
				return err
			}
			relPath = filepath.ToSlash(relPath)
			if info.IsDir() {
				relPath += "/"
			}

			header, err := zip.FileInfoHeader(info)
			if err != nil {
				return err
			}
			header.Name = relPath
			header.Method = zip.Store
			writer, err := zipWriter.CreateHeader(header)
			if err != nil {
				return err
			}

			if !info.IsDir() {
				file, err := os.Open(path)
				if err != nil {
					return err
				}
				defer file.Close()
				_, err = io.Copy(writer, io.LimitReader(file, info.Size()+1))
				if err != nil {
					return err
				}
			}
			return nil
		})
		if err != nil {
			logger.L.Error("share zip download failed", "path", fullPath, "err", err)
			return
		}
	}
}
