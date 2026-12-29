package service

import (
	"crypto/md5"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"hash/crc32"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	"go-file-server/internal/config"
	"go-file-server/internal/httpx"
	"go-file-server/internal/logger"
	"go-file-server/internal/storage"
	"go-file-server/internal/util"

	"github.com/gin-gonic/gin"
)

// UploadChunk handles chunked file uploads from the frontend.
// @Summary      Upload Chunk
// @Description  Upload a chunk of a file. Supports resumable uploads with start/uploading/end/cancel status.
// @Tags         Files
// @Accept       multipart/form-data
// @Produce      json
// @Security     BearerAuth
// @Security     CookieAuth
// @Param        identifier   formData  string  true   "Upload identifier"
// @Param        status       formData  string  true   "Chunk status: start, uploading, end, cancel"
// @Param        filename     formData  string  true   "Target filename"
// @Param        destination  formData  string  true   "Destination directory"
// @Param        chunkNumber  formData  int     true   "Chunk number (1-indexed)"
// @Param        totalChunks  formData  int     true   "Total number of chunks"
// @Param        checksum     formData  string  false  "Chunk checksum (CRC32/MD5/SHA256)"
// @Param        chunk        formData  file    true   "The chunk file data"
// @Success      200          {object}  map[string]interface{}
// @Failure      400          {object}  map[string]interface{}
// @Failure      413          {object}  map[string]interface{}
// @Failure      507          {object}  map[string]interface{}
// @Router       /api/user/files/upload-chunk [post]
func UploadChunk(c *gin.Context, cfg *config.CloudConfig) {
	// Quick check on Content-Length to prevent massive abuse before parsing
	if config.AppCloudConfig != nil {
		// allow some overhead for multipart form data, e.g., 1MB
		maxAllowed := config.AppCloudConfig.UploadChunkSize + 1024*1024
		if c.Request.ContentLength > maxAllowed {
			httpx.Err(c, http.StatusRequestEntityTooLarge, "Request body too large")
			return
		}
		// Wrap the request body with http.MaxBytesReader to enforce the limit during parsing
		// This prevents malicious clients from omitting Content-Length and sending huge bodies,
		// which would otherwise cause disk exhaustion during c.FormFile parsing or OOM.
		c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, maxAllowed)
	}

	identifier := c.PostForm("identifier")
	status := c.PostForm("status") // "start", "uploading", "end", "cancel"

	if identifier == "" {
		httpx.Err(c, http.StatusBadRequest, "Missing identifier")
		return
	}

	if !util.IsSafePathComponent(identifier) {
		httpx.Err(c, http.StatusBadRequest, "Invalid identifier")
		return
	}

	// Create temp directory for this upload inside .cloud_reserve/upload_temp
	tempDir := uploadTempDir(cfg.Server.FileRoot, identifier)

	// Serialize requests for this identifier so a retried chunk cannot race a
	// merge in progress and the completion check stays atomic.
	unlock := lockUpload(identifier)
	defer unlock()

	logger.L.Debug("upload chunk", "identifier", identifier, "status", status, "filename", c.PostForm("filename"), "chunk", c.PostForm("chunkNumber"), "total", c.PostForm("totalChunks"))

	// If the frontend is aborting the upload
	if status == "cancel" {
		clearUploadTemp(tempDir)
		httpx.OK(c, http.StatusOK, gin.H{"message": "Upload cancelled", "status": "cancelled"})
		return
	}

	filename := c.PostForm("filename")
	destination := c.PostForm("destination")
	if err := ValidateOwnerRecycleBinPaths(cfg, []string{destination}); err != nil {
		httpx.Err(c, http.StatusForbidden, "Upload is not allowed inside the recycle bin")
		return
	}
	chunkNumberStr := c.PostForm("chunkNumber")
	totalChunksStr := c.PostForm("totalChunks")
	checksum := c.PostForm("checksum")

	if filename == "" || chunkNumberStr == "" || totalChunksStr == "" {
		httpx.Err(c, http.StatusBadRequest, "Missing required fields")
		return
	}

	chunkNumber, err := strconv.Atoi(chunkNumberStr)
	if err != nil {
		httpx.Err(c, http.StatusBadRequest, "Invalid chunkNumber")
		return
	}

	totalChunks, err := strconv.Atoi(totalChunksStr)
	if err != nil {
		httpx.Err(c, http.StatusBadRequest, "Invalid totalChunks")
		return
	}

	// A fresh upload starts from a clean slate, dropping any completion marker
	// left by a previous upload that reused this identifier. Any other request
	// for an already-completed identifier is a replay (the merge succeeded but
	// the response was lost) and is answered as a no-op success.
	if status == "start" && chunkNumber == 1 {
		clearUploadTemp(tempDir)
	} else if completion, done := completedUpload(cfg.Server.FileRoot, identifier); done {
		httpx.OK(c, http.StatusOK, gin.H{
			"message": "Upload complete",
			"status":  "done",
			"path":    completion.VirtualPath,
		})
		return
	}

	// Validate destination path against FileRoot to prevent path traversal
	destPath, err := util.SanitizeRepoPath(cfg.Server.FileRoot, destination)
	if err != nil {
		httpx.Err(c, http.StatusBadRequest, "Invalid destination path: "+err.Error())
		return
	}

	fs, err := util.OpenOwnerRootedFS(cfg.Server.FileRoot)
	if err != nil {
		httpx.Err(c, http.StatusInternalServerError, "Failed to create destination directory")
		return
	}
	defer fs.Close()
	destRel, err := fs.ResolveLexicalPath(destPath, true, true)
	if err != nil {
		httpx.Err(c, http.StatusBadRequest, "Invalid destination path: "+err.Error())
		return
	}

	// Make sure the destination directory exists
	if err := fs.MkdirAll(destRel, 0755); err != nil {
		httpx.Err(c, http.StatusInternalServerError, "Failed to create destination directory")
		return
	}

	// Validate filename
	cleanFilename, err := util.SanitizeFilename(filename)
	if err != nil {
		httpx.Err(c, http.StatusBadRequest, "Invalid filename")
		return
	}

	// Handle the uploaded chunk file
	fileHeader, err := c.FormFile("chunk")
	if err != nil {
		httpx.Err(c, http.StatusBadRequest, "Missing chunk file")
		return
	}

	// Check if this chunk will exceed the global storage limit
	if config.AppCloudConfig != nil {
		if err := storage.HasSufficientStorage(config.AppCloudConfig.StorageLimit, fileHeader.Size); err != nil {
			httpx.Err(c, http.StatusInsufficientStorage, "Storage limit exceeded")
			return
		}
	}

	// Double check the exact part size
	if config.AppCloudConfig != nil {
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

	if err := os.MkdirAll(tempDir, 0755); err != nil {
		httpx.Err(c, http.StatusInternalServerError, "Failed to create temp directory")
		return
	}

	// Save chunk safely by streaming to a .tmp file first, then renaming
	chunkPath := filepath.Join(tempDir, fmt.Sprintf("chunk_%d", chunkNumber))
	tmpChunkPath := chunkPath + ".tmp"

	tmpOutFile, err := os.Create(tmpChunkPath)
	if err != nil {
		httpx.Err(c, http.StatusInternalServerError, "Failed to create temporary file for chunk")
		return
	}

	// Stream file to disk to avoid loading whole chunk in memory
	if _, err := io.Copy(tmpOutFile, file); err != nil {
		tmpOutFile.Close()
		os.Remove(tmpChunkPath)
		if strings.Contains(err.Error(), "no space left on device") {
			httpx.Err(c, http.StatusInternalServerError, "Cloud storage quota exceeded or disk is full")
			return
		}
		httpx.Err(c, http.StatusInternalServerError, "Failed to save chunk data")
		return
	}
	tmpOutFile.Close()

	// Verify checksum if provided by frontend
	if checksum != "" {
		if !verifyChecksumFile(tmpChunkPath, checksum) {
			os.Remove(tmpChunkPath)
			httpx.Err(c, http.StatusBadRequest, "Checksum mismatch")
			return
		}
		logger.L.Debug("chunk checksum verified", "identifier", identifier, "chunk", chunkNumber)
	}

	if err := os.Rename(tmpChunkPath, chunkPath); err != nil {
		// Clean up the temp file if rename fails
		os.Remove(tmpChunkPath)
		httpx.Err(c, http.StatusInternalServerError, "Failed to rename chunk file")
		return
	}

	// Record chunk usage
	storage.AddUsage(fileHeader.Size)

	// If this is the last chunk, combine them
	if status == "end" || chunkNumber == totalChunks {
		// Verify all chunks exist
		for i := 1; i <= totalChunks; i++ {
			if _, err := os.Stat(filepath.Join(tempDir, fmt.Sprintf("chunk_%d", i))); os.IsNotExist(err) {
				httpx.Err(c, http.StatusBadRequest, fmt.Sprintf("Missing chunk %d", i))
				return
			}
		}

		// Prepare the final path
		candidateRel := joinRootRelative(destRel, cleanFilename)
		if _, err := fs.ExistingDestination(candidateRel); err != nil {
			if errors.Is(err, util.ErrPolicy) {
				httpx.Err(c, http.StatusBadRequest, "Invalid destination path")
			} else {
				httpx.Err(c, http.StatusInternalServerError, "Failed to inspect upload destination")
			}
			return
		}
		finalRel, err := fs.UniquePath(candidateRel, util.UniqueSpaced)
		if err != nil {
			httpx.Err(c, http.StatusBadRequest, "Invalid destination path")
			return
		}
		finalDest := fs.ActualPath(finalRel)

		outFile, err := fs.OpenFile(finalRel, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0o644)
		if err != nil {
			httpx.Err(c, http.StatusInternalServerError, "Failed to create final file")
			return
		}

		// Append all chunks to the final file
		var finalSize int64
		for i := 1; i <= totalChunks; i++ {
			cp := filepath.Join(tempDir, fmt.Sprintf("chunk_%d", i))
			chunkFile, err := os.Open(cp)
			if err != nil {
				outFile.Close()
				_ = fs.Remove(finalRel)
				httpx.Err(c, http.StatusInternalServerError, "Failed to open chunk during merge")
				return
			}
			n, err := io.Copy(outFile, chunkFile)
			if err != nil {
				chunkFile.Close()
				outFile.Close()
				_ = fs.Remove(finalRel)
				httpx.Err(c, http.StatusInternalServerError, "Failed to write final file")
				return
			}
			finalSize += n
			chunkFile.Close()
		}
		if err := outFile.Close(); err != nil {
			_ = fs.Remove(finalRel)
			httpx.Err(c, http.StatusInternalServerError, "Failed to finalize uploaded file")
			return
		}

		storage.AddUsage(finalSize)

		// Record completion before dropping the chunk data so a retry whose
		// response was lost can be replayed as a success.
		virtualPath := filepath.ToSlash(filepath.Clean(filepath.Join(destination, filepath.Base(finalDest))))
		chunkBytes := storage.GetPathSize(tempDir)
		if err := writeUploadCompletion(tempDir, uploadCompletion{
			VirtualPath:  virtualPath,
			PhysicalPath: finalDest,
			Size:         finalSize,
			CompletedAt:  time.Now(),
		}); err != nil {
			logger.L.Warn("failed to write upload completion marker", "identifier", identifier, "err", err)
		}

		// Drop the chunk data but keep the (tiny) marker for idempotent
		// replays; the stale-upload sweep reaps it later.
		for i := 1; i <= totalChunks; i++ {
			_ = os.Remove(filepath.Join(tempDir, fmt.Sprintf("chunk_%d", i)))
		}
		storage.SubtractUsage(chunkBytes)

		httpx.OK(c, http.StatusOK, gin.H{
			"message": "Upload complete",
			"status":  "done",
			"path":    virtualPath,
		})
		logger.L.Info("upload complete", "identifier", identifier, "file", filepath.Base(finalDest), "dest", finalDest, "size", finalSize)
		return
	}

	httpx.OK(c, http.StatusOK, gin.H{"message": "Chunk uploaded", "status": "uploading"})
}

// verifyChecksumFile attempts to match the provided checksum using common algorithms by streaming the file
func verifyChecksumFile(filePath string, expected string) bool {
	f, err := os.Open(filePath)
	if err != nil {
		return false
	}
	defer f.Close()

	// Try CRC32 (common for lightweight rolling checksums)
	if len(expected) == 8 {
		h := crc32.NewIEEE()
		if _, err := io.Copy(h, f); err == nil {
			return fmt.Sprintf("%08x", h.Sum(nil)) == expected
		}
		return false
	}
	// Try MD5
	if len(expected) == 32 {
		h := md5.New()
		if _, err := io.Copy(h, f); err == nil {
			return hex.EncodeToString(h.Sum(nil)) == expected
		}
		return false
	}
	// Try SHA256
	if len(expected) == 64 {
		h := sha256.New()
		if _, err := io.Copy(h, f); err == nil {
			return hex.EncodeToString(h.Sum(nil)) == expected
		}
		return false
	}

	// Fallback to testing all if length doesn't directly imply algorithm
	hCrc := crc32.NewIEEE()
	hMd5 := md5.New()
	hSha256 := sha256.New()
	w := io.MultiWriter(hCrc, hMd5, hSha256)
	if _, err := io.Copy(w, f); err != nil {
		return false
	}

	if fmt.Sprintf("%08x", hCrc.Sum(nil)) == expected {
		return true
	}
	if hex.EncodeToString(hMd5.Sum(nil)) == expected {
		return true
	}
	if hex.EncodeToString(hSha256.Sum(nil)) == expected {
		return true
	}

	return false
}
