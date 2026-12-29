package controller

import (
	"errors"
	"net/http"

	"go-file-server/internal/config"
	"go-file-server/internal/httpx"
	"go-file-server/internal/logger"
	"go-file-server/internal/service"
	"go-file-server/internal/storage"

	"github.com/gin-gonic/gin"
	authgin "github.com/leonkhoo123/gonet-auth/adapters/gin"
)

func FilesRoutes(router *gin.RouterGroup, cfg *config.CloudConfig) {
	api := router.Group("/files")

	api.GET("/file-test", fileTestHandler)

	api.GET("/file-list", func(c *gin.Context) {
		service.FileList(c, cfg)
	})

	api.GET("/storage-usage", storageUsageHandler)

	api.POST("/copy", copyFilesHandler(cfg))
	api.POST("/move", moveFilesHandler(cfg))
	api.POST("/cancel", cancelOperationHandler)
	api.POST("/delete", deleteFilesHandler(cfg))
	api.POST("/delete-permanent", deletePermanentFilesHandler(cfg))
	api.POST("/rename", renameFileHandler(cfg))
	api.POST("/create-folder", createFolderHandler(cfg))
	api.POST("/properties", filePropertiesHandler(cfg))
	api.POST("/check-duplicates", func(c *gin.Context) {
		service.CheckDuplicates(c, cfg)
	})
	api.POST("/check-upload-duplicates", func(c *gin.Context) {
		service.CheckUploadDuplicates(c, cfg)
	})
	api.GET("/download", func(c *gin.Context) {
		service.DownloadFiles(c, cfg)
	})
	api.POST("/upload-chunk", func(c *gin.Context) {
		service.UploadChunk(c, cfg)
	})
	api.POST("/save-text", saveTextHandler(cfg))

	api.Static("/static", "./static")
}

// fileTestHandler godoc
// @Summary      File API Health Check
// @Description  Simple health check for the files API module.
// @Tags         Files
// @Produce      plain
// @Security     BearerAuth
// @Security     CookieAuth
// @Success      200  {string}  string  "OK"
// @Router       /api/user/files/file-test [get]
func fileTestHandler(c *gin.Context) {
	c.String(http.StatusOK, "OK")
}

// storageUsageHandler godoc
// @Summary      Storage Usage
// @Description  Get current storage usage and limit.
// @Tags         Files
// @Produce      json
// @Security     BearerAuth
// @Security     CookieAuth
// @Success      200  {object}  map[string]interface{}
// @Router       /api/user/files/storage-usage [get]
func storageUsageHandler(c *gin.Context) {
	var limit int64 = 0
	if config.AppCloudConfig != nil {
		limit = config.AppCloudConfig.StorageLimit
	}
	httpx.OK(c, http.StatusOK, gin.H{
		"used":  storage.GetUsage(),
		"limit": limit,
	})
}

// copyFilesHandler godoc
// @Summary      Copy Files
// @Description  Start an asynchronous copy operation for files/directories.
// @Tags         Files
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Security     CookieAuth
// @Param        body  body      service.CopyReq  true  "Copy request"
// @Success      200   {object}  map[string]interface{}
// @Failure      400   {object}  map[string]interface{}
// @Router       /api/user/files/copy [post]
func copyFilesHandler(cfg *config.CloudConfig) gin.HandlerFunc {
	return func(c *gin.Context) {
		var req service.CopyReq
		if err := c.ShouldBindJSON(&req); err != nil {
			httpx.Err(c, http.StatusBadRequest, err.Error())
			return
		}
		requestID := c.GetString("request_id")
		username := c.GetString(authgin.KeyUsername)
		if err := service.CopyFiles(req, cfg, requestID, username); err != nil {
			if errors.Is(err, service.ErrRecycleBinForbidden) {
				httpx.Err(c, http.StatusForbidden, "Recycle bin operation is not allowed")
				return
			}
			logger.L.Error("copy files failed", "err", err, "username", username)
			httpx.Err(c, http.StatusBadRequest, "failed to start copy operation")
			return
		}
		httpx.Msg(c, http.StatusOK, "Copy operation started")
	}
}

// moveFilesHandler godoc
// @Summary      Move Files
// @Description  Start an asynchronous move operation for files/directories.
// @Tags         Files
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Security     CookieAuth
// @Param        body  body      service.MoveReq  true  "Move request"
// @Success      200   {object}  map[string]interface{}
// @Failure      400   {object}  map[string]interface{}
// @Router       /api/user/files/move [post]
func moveFilesHandler(cfg *config.CloudConfig) gin.HandlerFunc {
	return func(c *gin.Context) {
		var req service.MoveReq
		if err := c.ShouldBindJSON(&req); err != nil {
			httpx.Err(c, http.StatusBadRequest, err.Error())
			return
		}
		requestID := c.GetString("request_id")
		username := c.GetString(authgin.KeyUsername)
		if err := service.MoveFiles(req, cfg, requestID, username); err != nil {
			if errors.Is(err, service.ErrRecycleBinForbidden) {
				httpx.Err(c, http.StatusForbidden, "Recycle bin operation is not allowed")
				return
			}
			logger.L.Error("move files failed", "err", err, "username", username)
			httpx.Err(c, http.StatusBadRequest, "failed to start move operation")
			return
		}
		httpx.Msg(c, http.StatusOK, "Move operation started")
	}
}

// cancelOperationHandler godoc
// @Summary      Cancel Operation
// @Description  Cancel a running or queued file operation by its operation ID.
// @Tags         Files
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Security     CookieAuth
// @Param        body  body      service.CancelReq  true  "Cancel request"
// @Success      200   {object}  map[string]interface{}
// @Failure      400   {object}  map[string]interface{}
// @Router       /api/user/files/cancel [post]
func cancelOperationHandler(c *gin.Context) {
	var req service.CancelReq
	if err := c.ShouldBindJSON(&req); err != nil {
		httpx.Err(c, http.StatusBadRequest, err.Error())
		return
	}
	username := c.GetString(authgin.KeyUsername)
	if err := service.CancelOperation(req, username); err != nil {
		logger.L.Warn("cancel operation denied", "err", err, "username", username, "opId", req.OpID)
		httpx.Err(c, http.StatusForbidden, "failed to cancel operation")
		return
	}
	httpx.Msg(c, http.StatusOK, "Operation cancelled")
}

// deleteFilesHandler godoc
// @Summary      Soft Delete Files
// @Description  Move files/directories to the recycle bin (.cloud_delete).
// @Tags         Files
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Security     CookieAuth
// @Param        body  body      service.DeleteReq  true  "Delete request"
// @Success      200   {object}  map[string]interface{}
// @Failure      400   {object}  map[string]interface{}
// @Router       /api/user/files/delete [post]
func deleteFilesHandler(cfg *config.CloudConfig) gin.HandlerFunc {
	return func(c *gin.Context) {
		var req service.DeleteReq
		if err := c.ShouldBindJSON(&req); err != nil {
			httpx.Err(c, http.StatusBadRequest, err.Error())
			return
		}
		requestID := c.GetString("request_id")
		username := c.GetString(authgin.KeyUsername)
		if err := service.DeleteFiles(req, cfg, requestID, username); err != nil {
			if errors.Is(err, service.ErrRecycleBinForbidden) {
				httpx.Err(c, http.StatusForbidden, "Use permanent deletion inside the recycle bin")
				return
			}
			logger.L.Error("delete files failed", "err", err, "username", username)
			httpx.Err(c, http.StatusBadRequest, "failed to start delete operation")
			return
		}
		httpx.Msg(c, http.StatusOK, "Delete operation started")
	}
}

// deletePermanentFilesHandler godoc
// @Summary      Permanent Delete
// @Description  Permanently delete files/directories (bypass recycle bin).
// @Tags         Files
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Security     CookieAuth
// @Param        body  body      service.DeleteReq  true  "Delete request"
// @Success      200   {object}  map[string]interface{}
// @Failure      400   {object}  map[string]interface{}
// @Router       /api/user/files/delete-permanent [post]
func deletePermanentFilesHandler(cfg *config.CloudConfig) gin.HandlerFunc {
	return func(c *gin.Context) {
		var req service.DeleteReq
		if err := c.ShouldBindJSON(&req); err != nil {
			httpx.Err(c, http.StatusBadRequest, err.Error())
			return
		}
		requestID := c.GetString("request_id")
		username := c.GetString(authgin.KeyUsername)
		if err := service.DeletePermanentFiles(req, cfg, requestID, username); err != nil {
			logger.L.Error("permanent delete files failed", "err", err, "username", username)
			httpx.Err(c, http.StatusBadRequest, "failed to start permanent delete operation")
			return
		}
		httpx.Msg(c, http.StatusOK, "Permanent delete operation started")
	}
}

// renameFileHandler godoc
// @Summary      Rename File
// @Description  Rename a file or directory.
// @Tags         Files
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Security     CookieAuth
// @Param        body  body      service.RenameReq  true  "Rename request"
// @Success      200   {object}  map[string]interface{}
// @Failure      400   {object}  map[string]interface{}
// @Router       /api/user/files/rename [post]
func renameFileHandler(cfg *config.CloudConfig) gin.HandlerFunc {
	return func(c *gin.Context) {
		var req service.RenameReq
		if err := c.ShouldBindJSON(&req); err != nil {
			httpx.Err(c, http.StatusBadRequest, err.Error())
			return
		}
		if err := service.RenameFile(req, cfg); err != nil {
			if errors.Is(err, service.ErrRecycleBinForbidden) {
				httpx.Err(c, http.StatusForbidden, "Recycle bin operation is not allowed")
				return
			}
			logger.L.Error("rename file failed", "err", err, "source", req.Source, "newName", req.NewName)
			httpx.Err(c, http.StatusInternalServerError, "failed to rename file")
			return
		}
		httpx.Msg(c, http.StatusOK, "File renamed successfully")
	}
}

// createFolderHandler godoc
// @Summary      Create Folder
// @Description  Create a new directory.
// @Tags         Files
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Security     CookieAuth
// @Param        body  body      service.CreateFolderReq  true  "Create folder request"
// @Success      200   {object}  map[string]interface{}
// @Failure      400   {object}  map[string]interface{}
// @Router       /api/user/files/create-folder [post]
func createFolderHandler(cfg *config.CloudConfig) gin.HandlerFunc {
	return func(c *gin.Context) {
		var req service.CreateFolderReq
		if err := c.ShouldBindJSON(&req); err != nil {
			httpx.Err(c, http.StatusBadRequest, err.Error())
			return
		}
		if err := service.CreateFolder(req, cfg); err != nil {
			if errors.Is(err, service.ErrRecycleBinForbidden) {
				httpx.Err(c, http.StatusForbidden, "Recycle bin operation is not allowed")
				return
			}
			logger.L.Error("create folder failed", "err", err, "dir", req.Dir, "folderName", req.FolderName)
			httpx.Err(c, http.StatusInternalServerError, "failed to create folder")
			return
		}
		httpx.Msg(c, http.StatusOK, "Folder created successfully")
	}
}

// filePropertiesHandler godoc
// @Summary      File Properties
// @Description  Get metadata properties for files or directories.
// @Tags         Files
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Security     CookieAuth
// @Param        body  body      service.PropertiesReq  true  "Properties request"
// @Success      200   {object}  service.PropertiesResponse
// @Failure      400   {object}  map[string]interface{}
// @Router       /api/user/files/properties [post]
func filePropertiesHandler(cfg *config.CloudConfig) gin.HandlerFunc {
	return func(c *gin.Context) {
		var req service.PropertiesReq
		if err := c.ShouldBindJSON(&req); err != nil {
			httpx.Err(c, http.StatusBadRequest, err.Error())
			return
		}
		res, err := service.GetFileProperties(req, cfg)
		if err != nil {
			logger.L.Error("get file properties failed", "err", err)
			httpx.Err(c, http.StatusInternalServerError, "failed to get file properties")
			return
		}
		httpx.OK(c, http.StatusOK, res)
	}
}

// saveTextHandler godoc
// @Summary      Save Text File
// @Description  Overwrite an existing text file with new content. Writes atomically and rejects stale baselines.
// @Tags         Files
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Security     CookieAuth
// @Param        body  body      service.SaveTextReq  true  "Save request"
// @Success      200   {object}  service.SaveTextResp
// @Failure      400   {object}  map[string]interface{}
// @Failure      403   {object}  map[string]interface{}
// @Failure      404   {object}  map[string]interface{}
// @Failure      409   {object}  map[string]interface{}
// @Failure      413   {object}  map[string]interface{}
// @Router       /api/user/files/save-text [post]
func saveTextHandler(cfg *config.CloudConfig) gin.HandlerFunc {
	return func(c *gin.Context) {
		// Bound the request body to the hard ceiling plus a little JSON overhead.
		c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, service.MaxTextSaveBytes+(1<<20))

		var req service.SaveTextReq
		if err := c.ShouldBindJSON(&req); err != nil {
			var maxBytesErr *http.MaxBytesError
			if errors.As(err, &maxBytesErr) {
				httpx.Err(c, http.StatusRequestEntityTooLarge, "content is too large")
				return
			}
			httpx.Err(c, http.StatusBadRequest, "invalid request body")
			return
		}

		res, err := service.SaveTextDocument(req, cfg)
		if err != nil {
			switch {
			case errors.Is(err, service.ErrSavePathRequired),
				errors.Is(err, service.ErrSaveContentMissing),
				errors.Is(err, service.ErrSaveNotRegular),
				errors.Is(err, service.ErrSaveNotText):
				httpx.Err(c, http.StatusBadRequest, err.Error())
			case errors.Is(err, service.ErrSaveForbidden):
				httpx.Err(c, http.StatusForbidden, "path is not allowed")
			case errors.Is(err, service.ErrSaveNotFound):
				httpx.Err(c, http.StatusNotFound, "file not found")
			case errors.Is(err, service.ErrSaveEmpty):
				httpx.Err(c, http.StatusBadRequest, "refusing to save empty content")
			case errors.Is(err, service.ErrSaveTooLarge):
				httpx.Err(c, http.StatusRequestEntityTooLarge, "content is too large")
			case errors.Is(err, service.ErrSaveConflict):
				var conflict *service.SaveConflictError
				if errors.As(err, &conflict) {
					c.JSON(http.StatusConflict, gin.H{
						"status": "error",
						"error":  "file changed on disk since it was opened",
						"data": gin.H{
							"size":     conflict.Size,
							"modified": conflict.Modified,
						},
					})
				} else {
					httpx.Err(c, http.StatusConflict, "file changed on disk since it was opened")
				}
			default:
				logger.L.Error("save text failed", "err", err, "path", req.Path)
				httpx.Err(c, http.StatusInternalServerError, "failed to save file")
			}
			return
		}

		httpx.OK(c, http.StatusOK, res)
	}
}
