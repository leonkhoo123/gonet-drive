package controller

import (
	"net/http"
	"path/filepath"
	"strings"

	"go-file-server/internal/config"
	"go-file-server/internal/httpx"
	"go-file-server/internal/middleware"
	"go-file-server/internal/repository"
	"go-file-server/internal/service"
	"go-file-server/internal/ws"

	"github.com/gin-gonic/gin"
	gonetjwt "github.com/leonkhoo123/gonet-auth/jwt"
)

// ShareFileRoutes handles accessing share files.
func ShareFileRoutes(router *gin.Engine, shareRepo repository.SharingRepository, jwtSvc *gonetjwt.Service) {
	// Share File Access (requires shareJwt token)
	fileAccess := router.Group("/api/share/file")
	fileAccess.Use(middleware.ShareAuthMiddleware(config.AppConfig, shareRepo, jwtSvc))
	{
		fileAccess.GET("/ws", ws.WsHandler)
		fileAccess.GET("/list", ShareFileList)
		fileAccess.GET("/download", ShareFileDownload)
		fileAccess.POST("/properties", ShareFileProperties)

		fileAccess.GET("/music/play/file/*filepath", ShareFileServe)
		fileAccess.GET("/video/play/file/*filepath", ShareFileServe)
		fileAccess.GET("/video/thumbnail/file/*filepath", ShareFileServe)
		fileAccess.GET("/photo/play/file/*filepath", ShareFileServe)
		fileAccess.GET("/photo/thumbnail/file/*filepath", ShareFileServe)
		fileAccess.GET("/photo/preview/file/*filepath", ShareFileServe)
		fileAccess.GET("/document/read/file/*filepath", ShareFileServe)

		// Modify Authority required
		modify := fileAccess.Group("")
		modify.Use(middleware.ShareModifyAuthorityMiddleware(config.AppConfig))
		{
			modify.POST("/upload-chunk", ShareFileUpload)
			modify.POST("/delete", ShareFileDeleteSoft)
			modify.POST("/delete-permanent", ShareFileDelete)
			modify.POST("/create-folder", ShareCreateFolder)
			modify.POST("/rename", ShareFileRename)
			modify.POST("/copy", ShareFileCopy)
			modify.POST("/move", ShareFileMove)
		}
	}
}

func shareFileScope(c *gin.Context) (service.ShareScope, bool) {
	authorizedPath, pathExists := c.Get("authorized_path")
	authority, authorityExists := c.Get("authority")
	authorizedPathString, pathOK := authorizedPath.(string)
	authorityString, authorityOK := authority.(string)
	if !pathExists || !authorityExists || !pathOK || !authorityOK {
		httpx.Err(c, http.StatusForbidden, "Invalid share authorization")
		return service.ShareScope{}, false
	}
	scope := service.ShareScope{
		AuthorizedPath: authorizedPathString,
		Authority:      authorityString,
		ShareID:        c.GetString("share_id"),
	}
	if repo, ok := c.Get("share_repository"); ok {
		scope.Repo, _ = repo.(repository.SharingRepository)
	}
	return scope, true
}

// ShareFileList lists files within a shared path.
func ShareFileList(c *gin.Context) {
	scope, ok := shareFileScope(c)
	if !ok {
		return
	}
	c.Set("share_root", scope.AuthorizedPath)
	service.ShareFileList(c, config.AppConfig, scope)
}

// ShareFileDownload downloads files from a shared path.
func ShareFileDownload(c *gin.Context) {
	scope, ok := shareFileScope(c)
	if !ok {
		return
	}
	c.Set("override_sources", c.QueryArray("source"))
	c.Set("share_root", scope.AuthorizedPath)
	service.ShareDownloadFiles(c, config.AppConfig, scope)
}

// ShareFileProperties gets file/directory properties in a shared path.
func ShareFileProperties(c *gin.Context) {
	scope, ok := shareFileScope(c)
	if !ok {
		return
	}

	var req service.PropertiesReq
	if err := c.ShouldBindJSON(&req); err != nil {
		httpx.Err(c, http.StatusBadRequest, "Invalid request")
		return
	}
	res, err := service.GetShareFileProperties(req, config.AppConfig, scope)
	if err != nil {
		service.RespondSharePathError(c, err)
		return
	}
	httpx.OK(c, http.StatusOK, res)
}

// ShareFileUpload uploads a file chunk to a shared path (requires modify authority).
func ShareFileUpload(c *gin.Context) {
	scope, ok := shareFileScope(c)
	if !ok {
		return
	}

	// Apply MaxBytesReader early since the destination is part of the form.
	if config.AppCloudConfig != nil {
		maxAllowed := config.AppCloudConfig.UploadChunkSize + 1024*1024
		c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, maxAllowed)
	}
	service.ShareUploadChunk(c, config.AppConfig, scope)
}

// ShareFileDelete permanently deletes files (requires modify authority).
func ShareFileDelete(c *gin.Context) {
	scope, ok := shareFileScope(c)
	if !ok {
		return
	}

	var req service.DeleteReq
	if err := c.ShouldBindJSON(&req); err != nil {
		httpx.Err(c, http.StatusBadRequest, "Invalid request")
		return
	}
	err := service.ShareDeletePermanentFiles(req, config.AppConfig, scope, c.GetString("request_id"), "share:"+c.GetString("share_id"))
	if err != nil {
		service.RespondSharePathError(c, err)
		return
	}
	httpx.Msg(c, http.StatusOK, "Files permanently deleted successfully")
}

// ShareCreateFolder creates a folder in a shared path (requires modify authority).
func ShareCreateFolder(c *gin.Context) {
	scope, ok := shareFileScope(c)
	if !ok {
		return
	}

	var req service.CreateFolderReq
	if err := c.ShouldBindJSON(&req); err != nil {
		httpx.Err(c, http.StatusBadRequest, "Invalid request format")
		return
	}
	if err := service.ShareCreateFolder(req, config.AppConfig, scope); err != nil {
		service.RespondSharePathError(c, err)
		return
	}
	httpx.Msg(c, http.StatusOK, "Folder created successfully")
}

// ShareFileServe serves media files from an ordinary shared path.
func ShareFileServe(c *gin.Context) {
	scope, ok := shareFileScope(c)
	if !ok {
		return
	}
	relPath := c.Param("filepath")
	target, err := service.ResolveShareContentPath(config.AppConfig, scope, relPath)
	if err != nil {
		service.RespondSharePathError(c, err)
		return
	}
	repoRelative, err := service.ShareRepoRelativePath(config.AppConfig, target)
	if err != nil {
		service.RespondSharePathError(c, err)
		return
	}

	// Media services reopen their filepath parameter. Supply a repository-relative
	// path, not the absolute on-disk target that used to be joined onto WORK_DIR.
	for i, p := range c.Params {
		if p.Key == "filepath" {
			c.Params[i].Value = "/" + filepath.ToSlash(repoRelative)
			break
		}
	}

	if strings.HasPrefix(c.Request.URL.Path, "/api/share/file/music/") {
		service.ServeMusic(c, config.AppConfig)
	} else if strings.HasPrefix(c.Request.URL.Path, "/api/share/file/video/thumbnail/") {
		service.ServeVideoThumbnail(c, config.AppConfig)
	} else if strings.HasPrefix(c.Request.URL.Path, "/api/share/file/video/") {
		service.ServeVideo(c, config.AppConfig)
	} else if strings.HasPrefix(c.Request.URL.Path, "/api/share/file/photo/thumbnail/") {
		service.ServePhotoThumbnail(c, config.AppConfig)
	} else if strings.HasPrefix(c.Request.URL.Path, "/api/share/file/photo/preview/") {
		service.ServePhotoPreview(c, config.AppConfig)
	} else if strings.HasPrefix(c.Request.URL.Path, "/api/share/file/photo/") {
		service.ServePhoto(c, config.AppConfig)
	} else if strings.HasPrefix(c.Request.URL.Path, "/api/share/file/document/") {
		service.ServeDocument(c, config.AppConfig)
	} else {
		c.AbortWithStatus(http.StatusNotFound)
	}
}

// ShareFileDeleteSoft soft-deletes files in an ordinary shared path.
func ShareFileDeleteSoft(c *gin.Context) {
	scope, ok := shareFileScope(c)
	if !ok {
		return
	}

	var req service.DeleteReq
	if err := c.ShouldBindJSON(&req); err != nil {
		httpx.Err(c, http.StatusBadRequest, "Invalid request")
		return
	}
	err := service.ShareDeleteFiles(req, config.AppConfig, scope, c.GetString("request_id"), "share:"+c.GetString("share_id"))
	if err != nil {
		service.RespondSharePathError(c, err)
		return
	}
	httpx.Msg(c, http.StatusOK, "Files deleted successfully")
}

// ShareFileRename renames a file in a shared path.
func ShareFileRename(c *gin.Context) {
	scope, ok := shareFileScope(c)
	if !ok {
		return
	}

	var payload struct {
		Source  string `json:"source"`
		NewName string `json:"newName"`
		OpID    string `json:"opId"`
	}
	if err := c.ShouldBindJSON(&payload); err != nil {
		httpx.Err(c, http.StatusBadRequest, "Invalid request")
		return
	}
	req := service.RenameReq{Source: payload.Source, NewName: payload.NewName, OpID: payload.OpID}
	if err := service.ShareRenameFile(req, config.AppConfig, scope); err != nil {
		service.RespondSharePathError(c, err)
		return
	}
	httpx.Msg(c, http.StatusOK, "File renamed successfully")
}

// ShareFileCopy copies files within a shared path.
func ShareFileCopy(c *gin.Context) {
	scope, ok := shareFileScope(c)
	if !ok {
		return
	}

	var payload struct {
		Sources []string `json:"sources"`
		DestDir string   `json:"destDir"`
		OpID    string   `json:"opId"`
	}
	if err := c.ShouldBindJSON(&payload); err != nil || len(payload.Sources) == 0 {
		httpx.Err(c, http.StatusBadRequest, "Invalid request")
		return
	}
	req := service.CopyReq{Sources: payload.Sources, DestDir: payload.DestDir, OpID: payload.OpID}
	if err := service.ShareCopyFiles(req, config.AppConfig, scope, c.GetString("request_id"), "share:"+c.GetString("share_id")); err != nil {
		service.RespondSharePathError(c, err)
		return
	}
	httpx.Msg(c, http.StatusOK, "Files copied successfully")
}

// ShareFileMove moves files within a shared path.
func ShareFileMove(c *gin.Context) {
	scope, ok := shareFileScope(c)
	if !ok {
		return
	}

	var payload struct {
		Sources []string `json:"sources"`
		DestDir string   `json:"destDir"`
		OpID    string   `json:"opId"`
	}
	if err := c.ShouldBindJSON(&payload); err != nil || len(payload.Sources) == 0 {
		httpx.Err(c, http.StatusBadRequest, "Invalid request")
		return
	}
	req := service.MoveReq{Sources: payload.Sources, DestDir: payload.DestDir, OpID: payload.OpID}
	if err := service.ShareMoveFiles(req, config.AppConfig, scope, c.GetString("request_id"), "share:"+c.GetString("share_id")); err != nil {
		service.RespondSharePathError(c, err)
		return
	}
	httpx.Msg(c, http.StatusOK, "Files moved successfully")
}
