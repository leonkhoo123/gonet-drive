package service

import (
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	"go-file-server/internal/config"
	"go-file-server/internal/httpx"
	"go-file-server/internal/storage"
	"go-file-server/internal/util"

	"github.com/gin-gonic/gin"
)

func shareUploadSessionID(scope ShareScope, identifier string) string {
	sum := sha256.Sum256([]byte(scope.ShareID + "\x00" + scope.AuthorizedPath + "\x00" + identifier))
	return "share-" + hex.EncodeToString(sum[:])
}

// ShareUploadChunk handles chunked uploads through an authorized share. The
// destination, filename, completion marker and every merge operation remain
// confined to the share root. Uploads in the recycle bin are always rejected.
func ShareUploadChunk(c *gin.Context, cfg *config.CloudConfig, input ShareScope) {
	resolved, err := resolveShareScope(cfg, input)
	if err != nil {
		RespondSharePathError(c, err)
		return
	}
	if err := resolved.authorize(shareOpUpload); err != nil {
		RespondSharePathError(c, err)
		return
	}

	if config.AppCloudConfig != nil {
		maxAllowed := config.AppCloudConfig.UploadChunkSize + 1024*1024
		if c.Request.ContentLength > maxAllowed {
			httpx.Err(c, http.StatusRequestEntityTooLarge, "Request body too large")
			return
		}
	}

	identifier := c.PostForm("identifier")
	status := c.PostForm("status")
	if identifier == "" {
		httpx.Err(c, http.StatusBadRequest, "Missing identifier")
		return
	}
	if !util.IsSafePathComponent(identifier) {
		httpx.Err(c, http.StatusBadRequest, "Invalid identifier")
		return
	}

	unlock := lockUpload(shareUploadSessionID(input, identifier))
	defer unlock()
	sessionID := shareUploadSessionID(input, identifier)
	tempDir := uploadTempDir(cfg.Server.FileRoot, sessionID)

	if status == "cancel" {
		clearUploadTemp(tempDir)
		httpx.OK(c, http.StatusOK, gin.H{"message": "Upload cancelled", "status": "cancelled"})
		return
	}

	filename := c.PostForm("filename")
	destinationRequest := c.PostForm("destination")
	chunkNumberStr := c.PostForm("chunkNumber")
	totalChunksStr := c.PostForm("totalChunks")
	checksum := c.PostForm("checksum")

	if filename == "" || chunkNumberStr == "" || totalChunksStr == "" {
		httpx.Err(c, http.StatusBadRequest, "Missing required fields")
		return
	}
	chunkNumber, err := strconv.Atoi(chunkNumberStr)
	if err != nil || chunkNumber < 1 {
		httpx.Err(c, http.StatusBadRequest, "Invalid chunkNumber")
		return
	}
	totalChunks, err := strconv.Atoi(totalChunksStr)
	if err != nil || totalChunks < 1 || chunkNumber > totalChunks {
		httpx.Err(c, http.StatusBadRequest, "Invalid totalChunks")
		return
	}

	if isExplicitPhysicalRootPath(resolved, destinationRequest) {
		httpx.Err(c, http.StatusForbidden, "Repository and internal roots cannot be used as mutation destinations")
		return
	}
	destination, err := resolved.resolveRequestTarget(destinationRequest, true)
	if err != nil {
		RespondSharePathError(c, err)
		return
	}
	if destination.Info != nil && !destination.Info.IsDir() {
		httpx.Err(c, http.StatusBadRequest, "Destination is not a directory")
		return
	}
	cleanFilename, err := validateShareName(filename)
	if err != nil {
		RespondSharePathError(c, err)
		return
	}

	root, err := resolved.openRoot()
	if err != nil {
		RespondSharePathError(c, err)
		return
	}
	defer root.Close()
	destRel, err := shareTargetOperationRel(resolved, destination)
	if err != nil {
		RespondSharePathError(c, err)
		return
	}
	if err := root.MkdirAll(destRel, 0o755); err != nil {
		httpx.Err(c, http.StatusInternalServerError, "Failed to create destination directory")
		return
	}

	if status == "start" && chunkNumber == 1 {
		clearUploadTemp(tempDir)
	} else if completion, done := completedUpload(cfg.Server.FileRoot, sessionID); done {
		if completion.ShareID == input.ShareID &&
			completion.AuthorizedPath == resolved.authorizedPath &&
			completion.Destination == destination.ClientPath &&
			completion.Filename == cleanFilename {
			if !isPathWithinRoot(resolved.authorizedRealRoot, completion.PhysicalPath) || !resolved.allowedRealPath(completion.PhysicalPath) {
				httpx.Err(c, http.StatusForbidden, "Upload completion is outside the authorized share")
				return
			}
			httpx.OK(c, http.StatusOK, gin.H{
				"message": "Upload complete",
				"status":  "done",
				"path":    completion.VirtualPath,
			})
			return
		}
	}

	fileHeader, err := c.FormFile("chunk")
	if err != nil {
		httpx.Err(c, http.StatusBadRequest, "Missing chunk file")
		return
	}
	if config.AppCloudConfig != nil {
		if err := storage.HasSufficientStorage(config.AppCloudConfig.StorageLimit, fileHeader.Size); err != nil {
			httpx.Err(c, http.StatusInsufficientStorage, "Storage limit exceeded")
			return
		}
		if fileHeader.Size > config.AppCloudConfig.UploadChunkSize {
			httpx.Err(c, http.StatusRequestEntityTooLarge, "Chunk size exceeds the allowed limit")
			return
		}
	}

	file, err := fileHeader.Open()
	if err != nil {
		httpx.Err(c, http.StatusInternalServerError, "Failed to open chunk file")
		return
	}
	defer file.Close()
	if err := os.MkdirAll(tempDir, 0o755); err != nil {
		httpx.Err(c, http.StatusInternalServerError, "Failed to create temp directory")
		return
	}
	tempRoot, err := os.OpenRoot(tempDir)
	if err != nil {
		httpx.Err(c, http.StatusInternalServerError, "Failed to create temp directory")
		return
	}
	defer tempRoot.Close()

	chunkName := fmt.Sprintf("chunk_%d", chunkNumber)
	tmpName := chunkName + ".tmp"
	tmpOutFile, err := tempRoot.OpenFile(tmpName, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0o600)
	if err != nil {
		httpx.Err(c, http.StatusInternalServerError, "Failed to create temporary file for chunk")
		return
	}
	if _, err := io.Copy(tmpOutFile, file); err != nil {
		tmpOutFile.Close()
		_ = tempRoot.Remove(tmpName)
		if strings.Contains(err.Error(), "no space left on device") {
			httpx.Err(c, http.StatusInternalServerError, "Cloud storage quota exceeded or disk is full")
			return
		}
		httpx.Err(c, http.StatusInternalServerError, "Failed to save chunk data")
		return
	}
	if err := tmpOutFile.Close(); err != nil {
		_ = tempRoot.Remove(tmpName)
		httpx.Err(c, http.StatusInternalServerError, "Failed to save chunk data")
		return
	}

	if checksum != "" && !verifyChecksumFile(filepath.Join(tempDir, tmpName), checksum) {
		_ = tempRoot.Remove(tmpName)
		httpx.Err(c, http.StatusBadRequest, "Checksum mismatch")
		return
	}
	if err := tempRoot.Rename(tmpName, chunkName); err != nil {
		_ = tempRoot.Remove(tmpName)
		httpx.Err(c, http.StatusInternalServerError, "Failed to rename chunk file")
		return
	}
	storage.AddUsage(fileHeader.Size)

	if status == "end" || chunkNumber == totalChunks {
		for i := 1; i <= totalChunks; i++ {
			chunkPath := fmt.Sprintf("chunk_%d", i)
			info, err := tempRoot.Lstat(chunkPath)
			if err != nil || !info.Mode().IsRegular() {
				httpx.Err(c, http.StatusBadRequest, fmt.Sprintf("Missing chunk %d", i))
				return
			}
		}

		candidateRel := joinRootRelative(destRel, cleanFilename)
		candidateActual := rootActualPath(resolved, candidateRel)
		if info, lstatErr := root.Lstat(candidateRel); lstatErr == nil && info.Mode()&os.ModeSymlink != 0 {
			realTarget, resolveErr := filepath.EvalSymlinks(candidateActual)
			if resolveErr != nil || !resolved.allowedRealPath(realTarget) {
				httpx.Err(c, http.StatusForbidden, "Upload destination symlink is outside the authorized share")
				return
			}
		} else if lstatErr != nil && !os.IsNotExist(lstatErr) {
			httpx.Err(c, http.StatusInternalServerError, "Failed to inspect upload destination")
			return
		}

		finalRel, err := uniqueRootPath(root, candidateRel)
		if err != nil {
			httpx.Err(c, http.StatusBadRequest, "Invalid destination path")
			return
		}
		outFile, err := root.OpenFile(finalRel, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0o644)
		if err != nil {
			httpx.Err(c, http.StatusInternalServerError, "Failed to create final file")
			return
		}

		var finalSize int64
		for i := 1; i <= totalChunks; i++ {
			chunkFile, err := tempRoot.Open(fmt.Sprintf("chunk_%d", i))
			if err != nil {
				outFile.Close()
				_ = root.Remove(finalRel)
				httpx.Err(c, http.StatusInternalServerError, "Failed to open chunk during merge")
				return
			}
			n, copyErr := io.Copy(outFile, chunkFile)
			closeErr := chunkFile.Close()
			if copyErr != nil || closeErr != nil {
				outFile.Close()
				_ = root.Remove(finalRel)
				httpx.Err(c, http.StatusInternalServerError, "Failed to write final file")
				return
			}
			finalSize += n
		}
		if err := outFile.Close(); err != nil {
			_ = root.Remove(finalRel)
			httpx.Err(c, http.StatusInternalServerError, "Failed to finalize uploaded file")
			return
		}
		storage.AddUsage(finalSize)

		finalActual := rootActualPath(resolved, finalRel)
		virtualPath := filepath.ToSlash(filepath.Clean(filepath.Join(destinationRequest, filepath.Base(finalActual))))
		chunkBytes := storage.GetPathSize(tempDir)
		if err := writeUploadCompletion(tempDir, uploadCompletion{
			VirtualPath:    virtualPath,
			PhysicalPath:   finalActual,
			Size:           finalSize,
			CompletedAt:    time.Now(),
			ShareID:        input.ShareID,
			AuthorizedPath: resolved.authorizedPath,
			Destination:    destination.ClientPath,
			Filename:       cleanFilename,
		}); err != nil {
			// The file itself is complete even if an idempotent replay marker
			// cannot be written.
		}
		for i := 1; i <= totalChunks; i++ {
			_ = tempRoot.Remove(fmt.Sprintf("chunk_%d", i))
		}
		storage.SubtractUsage(chunkBytes)

		httpx.OK(c, http.StatusOK, gin.H{
			"message": "Upload complete",
			"status":  "done",
			"path":    virtualPath,
		})
		return
	}

	httpx.OK(c, http.StatusOK, gin.H{"message": "Chunk uploaded", "status": "uploading"})
}
