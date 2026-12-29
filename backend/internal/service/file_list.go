package service

import (
	"crypto/md5"
	"encoding/hex"
	"go-file-server/internal/config"
	"go-file-server/internal/httpx"
	"go-file-server/internal/storage"
	"go-file-server/internal/util"
	"io/fs"
	"net/http"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
)

// FileList lists files and directories at a given path.
// @Summary      List Files
// @Description  List files and directories at the specified path. Supports sorting by name, size, or modified time.
// @Tags         Files
// @Produce      json
// @Security     BearerAuth
// @Security     CookieAuth
// @Param        path       query     string  false  "Directory path (default: /)"
// @Param        sort       query     string  false  "Sort by: name, size, modified (default: name)"
// @Param        order      query     string  false  "Sort order: asc, desc (default: asc)"
// @Param        showHidden query     string  false  "Show hidden files: true, false (default: false)"
// @Success      200        {object}  map[string]interface{}
// @Failure      403        {object}  map[string]interface{}
// @Failure      404        {object}  map[string]interface{}
// @Router       /api/user/files/file-list [get]
func FileList(c *gin.Context, cfg *config.CloudConfig) {
	relPath := c.Query("path") // e.g. /, /videos, /videos/travel/2024
	absRepoRoot, err := util.CanonicalRepoRoot(cfg.Server.FileRoot)
	if err != nil {
		c.AbortWithStatus(http.StatusForbidden)
		return
	}
	fullPath, err := util.SanitizeRepoPath(absRepoRoot, relPath)
	if err != nil {
		c.AbortWithStatus(http.StatusForbidden)
		return
	}
	cleanPath, err := filepath.Rel(absRepoRoot, fullPath)
	if err != nil {
		c.AbortWithStatus(http.StatusForbidden)
		return
	}
	if cleanPath == "." {
		cleanPath = "/"
	} else {
		cleanPath = "/" + filepath.ToSlash(cleanPath)
	}
	// Expose the on-disk ".cloud_reserve/.cloud_delete" as "/.cloud_delete".
	cleanPath = util.ToVirtualPath(cleanPath)

	displayPath := cleanPath

	// Auto-create .cloud_delete directory if requested and it doesn't exist
	if cleanPath == util.RecycleBinVirtualPath {
		if _, err := os.Stat(fullPath); os.IsNotExist(err) {
			os.MkdirAll(fullPath, 0755)
		}
	}

	sortBy := c.DefaultQuery("sort", "name") // name | size | modified
	order := c.DefaultQuery("order", "asc")  // asc | desc

	showHiddenStr := c.DefaultQuery("showHidden", "false")
	showHidden := showHiddenStr == "true"

	// Find shared paths
	sharedPaths := make(map[string]bool)
	if config.DB != nil {
		likePattern := displayPath
		if displayPath == "/" {
			likePattern = "/%"
		} else {
			likePattern = displayPath + "/%"
		}

		rows, err := config.DB.Query(
			`SELECT path FROM sharing_info WHERE expires_at > ? AND path LIKE ?`,
			time.Now(), likePattern,
		)
		if err == nil {
			defer rows.Close()
			for rows.Next() {
				var p string
				if err := rows.Scan(&p); err == nil {
					sharedPaths[p] = true
				}
			}
		}
	}

	allowRecycleBin := isVirtualRecycleBinPath(cleanPath)
	fullPath, allowedRoot, err := resolveListDirectory(cfg.Server.FileRoot, cleanPath, "/", allowRecycleBin)
	if err != nil {
		abortFileListPathError(c, err)
		return
	}

	entries, err := os.ReadDir(fullPath)
	isSingleFile := false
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
		if !isVisibleFileListEntry(e.Name(), showHidden) {
			continue
		}

		info, infoErr := e.Info()
		if infoErr != nil || info == nil {
			// The entry may have vanished or become un-stat-able after ReadDir.
			// Omit it instead of panicking or failing the entire directory.
			continue
		}
		if e.IsDir() {
			folderCount++
		} else {
			fileCount++
		}
		url := ""
		mediaType := ""

		itemPath := ""
		if isSingleFile {
			itemPath = displayPath
		} else {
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
		if isVideoFile(info.Name()) {
			url = buildMediaURL(baseURL, "/api/user/video/play/file", itemPath, "")
			mediaType = "video"
		} else if isPhotoFile(info.Name()) {
			url = buildMediaURL(baseURL, "/api/user/photo/play/file", itemPath, "")
			mediaType = "photo"
		} else if isMusicFile(info.Name()) {
			url = buildMediaURL(baseURL, "/api/user/music/play/file", itemPath, "")
			mediaType = "music"
		} else if isPdfFile(info.Name()) {
			url = buildMediaURL(baseURL, "/api/user/document/read/file", itemPath, "")
			mediaType = "pdf"
		} else if isTextFile(info.Name()) {
			url = buildMediaURL(baseURL, "/api/user/document/read/file", itemPath, "")
			mediaType = "text_documents"
		}

		isShared := sharedPaths[itemPath]
		item := FileListItem{
			Name:      e.Name(),
			Type:      map[bool]string{true: "dir", false: "file"}[e.IsDir()],
			Size:      info.Size(),
			Modified:  info.ModTime(),
			URL:       url,
			MediaType: mediaType,
			Path:      itemPath,
			IsShared:  &isShared,
		}
		if e.IsDir() {
			item.ItemCount = directoryItemCount(cfg.Server.FileRoot, allowedRoot, filepath.Join(fullPath, e.Name()), showHidden, allowRecycleBin)
		}
		result = append(result, item)
	}

	sortMethod := ""
	ordering := "asc"
	// --- Sorting ---
	sort.Slice(result, func(i, j int) bool {
		isDirI := result[i].Type == "dir"
		isDirJ := result[j].Type == "dir"

		// --- Always show folders first ---
		if isDirI != isDirJ {
			return isDirI // folders first
		}

		var less bool
		switch sortBy {
		case "size":
			// Only compare size if both are files
			if !isDirI && !isDirJ {
				less = result[i].Size < result[j].Size
			} else {
				// Folders: sort by name
				less = strings.ToLower(result[i].Name) < strings.ToLower(result[j].Name)
			}
			sortMethod = "size"

		case "modified":
			less = result[i].Modified.Before(result[j].Modified)
			sortMethod = "modified"

		default: // name
			less = strings.ToLower(result[i].Name) < strings.ToLower(result[j].Name)
			sortMethod = "name"
		}

		if order == "desc" {
			ordering = "desc"
			return !less
		}
		return less
	})

	// Enrich video items with container integrity status
	if videoIntegrityRepo != nil && len(result) > 0 {
		videoHashes := make([]string, 0)
		hashToIdx := make(map[string]int)
		for i, item := range result {
			if item.MediaType == "video" {
				h := md5.Sum([]byte(item.Path))
				hs := hex.EncodeToString(h[:])
				videoHashes = append(videoHashes, hs)
				hashToIdx[hs] = i
			}
		}
		if len(videoHashes) > 0 {
			corruptSet, err := videoIntegrityRepo.GetCorruptHashes(videoHashes)
			if err == nil {
				for h, idx := range hashToIdx {
					if corruptSet[h] {
						result[idx].IntegrityStatus = "corrupt"
					}
				}
			}
		}
	}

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
		"is_recycle_bin": allowRecycleBin,
		"storage": gin.H{
			"used":  storage.GetUsage(),
			"limit": limit,
		},
	}

	httpx.OK(c, http.StatusOK, response)
}

// helper function to detect video files
func isVideoFile(name string) bool {
	ext := strings.ToLower(filepath.Ext(name))
	switch ext {
	case ".mp4", ".mkv", ".mov", ".avi", ".webm":
		return true
	default:
		return false
	}
}

// helper function to detect photo files
func isPhotoFile(name string) bool {
	ext := strings.ToLower(filepath.Ext(name))
	switch ext {
	case ".jpg", ".jpeg", ".png", ".gif", ".bmp", ".webp", ".svg", ".heic", ".heif":
		return true
	default:
		return false
	}
}

// helper function to detect music files
func isMusicFile(name string) bool {
	ext := strings.ToLower(filepath.Ext(name))
	switch ext {
	case ".mp3", ".flac", ".wav", ".ogg", ".m4a", ".aac", ".wma":
		return true
	default:
		return false
	}
}

// helper function to detect text document files
func isTextFile(name string) bool {
	ext := strings.ToLower(filepath.Ext(name))
	switch ext {
	case ".txt", ".md", ".markdown", ".json", ".yaml", ".yml", ".xml", ".csv", ".ini", ".conf", ".cfg", ".log", ".sh", ".bash", ".zsh", ".js", ".jsx", ".ts", ".tsx", ".go", ".py", ".c", ".cpp", ".h", ".hpp", ".java", ".html", ".css", ".sql", ".dockerfile", "dockerfile", "makefile", ".bat", ".ps1":
		return true
	default:
		// Also allow specific filenames without extension
		lowerName := strings.ToLower(name)
		if lowerName == "dockerfile" || lowerName == "makefile" || lowerName == "caddyfile" {
			return true
		}
		return false
	}
}

// helper function to detect pdf files
func isPdfFile(name string) bool {
	ext := strings.ToLower(filepath.Ext(name))
	switch ext {
	case ".pdf":
		return true
	default:
		return false
	}
}
