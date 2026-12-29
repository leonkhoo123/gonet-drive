package service

import (
	"fmt"
	"go-file-server/internal/config"
	"go-file-server/internal/httpx"
	"go-file-server/internal/logger"
	"go-file-server/internal/util"
	"net/http"
	"os"
	"path/filepath"
	"time"

	"github.com/gin-gonic/gin"
)

// VideoDisqualified moves a video file to a disqualified folder.
// @Summary      Mark Video Disqualified
// @Description  Move a video file to the 'disqualified' subdirectory.
// @Tags         Media
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Security     CookieAuth
// @Param        body  body      object  true  "Request with path and opId"
// @Success      200   {object}  map[string]interface{}
// @Failure      400   {object}  map[string]interface{}
// @Router       /api/user/video/disqualified [post]
func VideoDisqualified(c *gin.Context, cfg *config.CloudConfig) {
	var req struct {
		Path string `json:"path"`
		OpID string `json:"opId"`
	}

	if err := c.ShouldBindJSON(&req); err != nil {
		httpx.Err(c, http.StatusBadRequest, "Invalid JSON payload")
		return
	}

	logger.L.Debug("video disqualified requested", "opId", req.OpID, "path", req.Path)

	if req.Path == "" {
		httpx.Err(c, http.StatusBadRequest, "Missing 'path' field")
		return
	}

	if err := ValidateOwnerRecycleBinPaths(cfg, []string{req.Path}); err != nil {
		httpx.Err(c, http.StatusForbidden, "Recycle bin operation is not allowed")
		return
	}

	// Sanitize source path
	srcPath, err := util.SanitizeRepoPath(cfg.Server.FileRoot, req.Path)
	if err != nil {
		httpx.Err(c, http.StatusForbidden, "Access forbidden: "+err.Error())
		return
	}
	parentDir := filepath.Dir(srcPath)
	disqualifiedDir := filepath.Join(parentDir, "disqualified")

	// Create disqualified folder if not exists
	if err := os.MkdirAll(disqualifiedDir, 0777); err != nil {
		httpx.Err(c, http.StatusInternalServerError, "Failed to create disqualified folder")
		return
	}

	// Destination file path
	// destPath := filepath.Join(disqualifiedDir, filepath.Base(srcPath))

	destPath, err := util.ResolveDuplicatePath(disqualifiedDir, filepath.Base(srcPath))
	if err != nil {
		httpx.Err(c, http.StatusBadRequest, "Invalid path")
		return
	}
	// Move (rename) file
	if err := os.Rename(srcPath, destPath); err != nil {
		httpx.Err(c, http.StatusInternalServerError, fmt.Sprintf("Failed to move file: %v", err))
		return
	}

	time.Sleep(500 * time.Millisecond) // sleep for 0.5 seconds

	httpx.OK(c, http.StatusOK, gin.H{
		"message":  "File moved to disqualified folder successfully",
		"original": req.Path,
		"new_path": filepath.ToSlash(filepath.Join(filepath.Dir(req.Path), "disqualified", filepath.Base(req.Path))),
	})
}
