package service

import (
	"archive/zip"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"

	"go-file-server/internal/config"
	"go-file-server/internal/httpx"
	"go-file-server/internal/logger"
	"go-file-server/internal/util"

	"github.com/gin-gonic/gin"
)

// DownloadFiles downloads files or directories as a ZIP archive or single file.
// @Summary      Download Files
// @Description  Download one or more files/directories. Single files are served directly; multiple items are packaged as a ZIP.
// @Tags         Files
// @Produce      octet-stream
// @Produce      application/zip
// @Security     BearerAuth
// @Security     CookieAuth
// @Param        source  query     []string  true  "Source file paths"
// @Success      200     {file}    binary
// @Failure      400     {object}  map[string]interface{}
// @Failure      404     {object}  map[string]interface{}
// @Router       /api/user/files/download [get]
func DownloadFiles(c *gin.Context, cfg *config.CloudConfig) {
	sources := c.QueryArray("source")
	if len(sources) == 0 {
		httpx.Err(c, http.StatusBadRequest, "no sources provided")
		return
	}
	if err := ValidateOwnerRecycleBinPaths(cfg, sources); err != nil {
		httpx.Err(c, http.StatusForbidden, "Download is not allowed inside the recycle bin")
		return
	}

	baseDir := cfg.Server.FileRoot

	// Validate all paths using SanitizeRepoPath for consistent path traversal protection
	var validPaths []string
	var totalValidFiles int
	for _, src := range sources {
		fullPath, err := util.SanitizeRepoPath(baseDir, src)
		if err != nil {
			httpx.Err(c, http.StatusBadRequest, "invalid path")
			return
		}

		info, err := os.Stat(fullPath)
		if err != nil {
			if os.IsNotExist(err) {
				continue // Skip non-existent files
			}
			httpx.Err(c, http.StatusInternalServerError, "error accessing file")
			return
		}

		validPaths = append(validPaths, fullPath)
		if info.IsDir() {
			totalValidFiles += 2 // Just an indicator that it's more than a single file
		} else {
			totalValidFiles++
		}
	}

	if len(validPaths) == 0 {
		httpx.Err(c, http.StatusNotFound, "no valid files found")
		return
	}

	// Case 1: Single file, download directly
	if len(validPaths) == 1 {
		info, err := os.Stat(validPaths[0])
		if err == nil && !info.IsDir() {
			c.Writer.Header().Set("X-Accel-Buffering", "no")
			c.Writer.Header().Set("Content-Type", "application/octet-stream")
			c.FileAttachment(validPaths[0], filepath.Base(validPaths[0]))
			return
		}
	}

	// Case 2: Multiple files or a single directory, stream as a zip archive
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
	timestamp := now.Unix()
	dateStr := now.Format("2006_01_02")
	zipFileName := fmt.Sprintf("%s_%d_%s_download.zip", dateStr, timestamp, cleanServerName.String())

	logger.L.Debug("creating zip download", "count", len(validPaths), "zipName", zipFileName)

	c.Writer.Header().Set("Content-Type", "application/zip")
	c.Writer.Header().Set("Content-Disposition", fmt.Sprintf(`attachment; filename="%s"`, zipFileName))
	c.Writer.Header().Set("X-Accel-Buffering", "no")

	// Write directly to the HTTP response writer
	zipWriter := zip.NewWriter(c.Writer)
	// We want no compression to save CPU power
	// To do this in Go zip, we need to register a custom compressor or use CreateHeader

	defer zipWriter.Close()

	for _, fullPath := range validPaths {
		err := filepath.Walk(fullPath, func(path string, info os.FileInfo, err error) error {
			if err != nil {
				return err
			}

			// Skip symlinks to prevent resource exhaustion (e.g., /dev/zero)
			if info.Mode()&os.ModeSymlink != 0 {
				return nil
			}

			// Calculate the relative path to store in the zip
			// For example, if downloading /base/folder, inside zip it should be folder/file
			relPath, err := filepath.Rel(filepath.Dir(fullPath), path)
			if err != nil {
				return err
			}

			// Ensure forward slashes in zip
			relPath = filepath.ToSlash(relPath)

			if info.IsDir() {
				// Directories in zip need a trailing slash
				relPath += "/"
			}

			header, err := zip.FileInfoHeader(info)
			if err != nil {
				return err
			}

			header.Name = relPath
			// Set method to Store (no compression)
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
				// Use LimitReader to prevent resource exhaustion from unexpectedly large files
				_, err = io.Copy(writer, io.LimitReader(file, info.Size()+1))
				if err != nil {
					return err
				}
			}
			return nil
		})

		if err != nil {
			logger.L.Error("zip download failed", "path", fullPath, "err", err)
			return
		}
	}
}
