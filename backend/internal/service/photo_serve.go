package service

import (
	"context"
	"crypto/md5"
	"encoding/hex"
	"errors"
	"fmt"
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
	"golang.org/x/sync/singleflight"
)

var thumbnailGroup singleflight.Group
var photoPreviewGroup singleflight.Group
var photoViewerPreviewGroup singleflight.Group

func md5Hex(value string) string {
	sum := md5.Sum([]byte(value))
	return hex.EncodeToString(sum[:])
}

func isHEIFPhoto(name string) bool {
	ext := strings.ToLower(filepath.Ext(name))
	return ext == ".heic" || ext == ".heif"
}

func heifContentType(name string) string {
	if strings.EqualFold(filepath.Ext(name), ".heif") {
		return "image/heif"
	}
	return "image/heic"
}

func etagMatches(header, etag string) bool {
	for _, candidate := range strings.Split(header, ",") {
		candidate = strings.TrimSpace(candidate)
		if candidate == "*" {
			return true
		}
		candidate = strings.TrimPrefix(candidate, "W/")
		if candidate == etag {
			return true
		}
	}
	return false
}

// ServePhoto serves photo/image files.
// @Summary      Serve Photo
// @Description  Serve a photo/image file.
// @Tags         Media
// @Produce      image/*
// @Security     BearerAuth
// @Security     CookieAuth
// @Param        filepath  path  string  true  "Relative file path"
// @Success      200  {file}  binary
// @Failure      403  {object}  map[string]interface{}
// @Failure      404  {object}  map[string]interface{}
// @Router       /api/user/photo/play/file/{filepath} [get]
func ServePhoto(c *gin.Context, cfg *config.CloudConfig) {
	relPath := c.Param("filepath")
	if rejectOwnerRecycleBinMedia(c, cfg, relPath) {
		return
	}
	fullPath, err := util.SanitizeRepoPath(cfg.Server.FileRoot, relPath)
	if err != nil {
		c.AbortWithStatus(http.StatusForbidden)
		return
	}

	stat, err := os.Stat(fullPath)
	if err != nil || stat.IsDir() {
		c.AbortWithStatus(http.StatusNotFound)
		return
	}

	if !isHEIFPhoto(fullPath) {
		c.File(fullPath)
		return
	}

	etag := fmt.Sprintf("\"%x-%x\"", stat.ModTime().UnixNano(), stat.Size())
	lastModified := stat.ModTime().UTC().Truncate(time.Second)
	c.Header("ETag", etag)
	c.Header("Last-Modified", lastModified.Format(http.TimeFormat))

	if ifNoneMatch := c.GetHeader("If-None-Match"); ifNoneMatch != "" {
		if etagMatches(ifNoneMatch, etag) {
			c.Status(http.StatusNotModified)
			return
		}
	} else if ifModifiedSince := c.GetHeader("If-Modified-Since"); ifModifiedSince != "" {
		if t, parseErr := http.ParseTime(ifModifiedSince); parseErr == nil && !lastModified.After(t) {
			c.Status(http.StatusNotModified)
			return
		}
	}

	ch := photoPreviewGroup.DoChan(fullPath, func() (interface{}, error) {
		ctx, cancel := context.WithTimeout(context.Background(), cfg.Server.ThumbnailGenerationTimeout)
		defer cancel()

		sem := GetThumbnailSemaphore()
		if err := sem.Acquire(ctx); err != nil {
			return nil, err
		}
		defer sem.Release()

		return GeneratePhotoPreview(ctx, fullPath)
	})

	var res singleflight.Result
	select {
	case <-c.Request.Context().Done():
		return
	case res = <-ch:
	}

	if res.Err != nil {
		if errors.Is(res.Err, context.DeadlineExceeded) || errors.Is(res.Err, context.Canceled) {
			c.Header("Retry-After", "5")
			httpx.Err(c, http.StatusTooManyRequests, "photo preview generation is busy, retry after a few seconds")
			return
		}
		logger.L.Error("photo preview generation failed", "file", fullPath, "err", res.Err)
		c.Header("Content-Type", heifContentType(fullPath))
		c.File(fullPath)
		return
	}

	data, ok := res.Val.([]byte)
	if !ok || len(data) == 0 {
		logger.L.Error("photo preview generation failed", "file", fullPath, "err", "empty preview data")
		c.Header("Content-Type", heifContentType(fullPath))
		c.File(fullPath)
		return
	}

	c.Data(http.StatusOK, "image/webp", data)
}

// ServePhotoThumbnail serves a generated thumbnail for a photo file
// ServePhotoThumbnail generates and serves a photo thumbnail.
// @Summary      Photo Thumbnail
// @Description  Generate and serve a thumbnail for a photo/image file.
// @Tags         Media
// @Produce      image/webp
// @Security     BearerAuth
// @Security     CookieAuth
// @Param        filepath  path  string  true  "Relative file path"
// @Success      200  {file}  binary
// @Failure      403  {object}  map[string]interface{}
// @Failure      404  {object}  map[string]interface{}
// @Router       /api/user/photo/thumbnail/file/{filepath} [get]
func ServePhotoThumbnail(c *gin.Context, cfg *config.CloudConfig) {
	relPath := c.Param("filepath")
	if rejectOwnerRecycleBinMedia(c, cfg, relPath) {
		return
	}
	fullPath, err := util.SanitizeRepoPath(cfg.Server.FileRoot, relPath)
	if err != nil {
		c.AbortWithStatus(http.StatusForbidden)
		return
	}

	stat, err := os.Stat(fullPath)
	if err != nil || stat.IsDir() {
		c.AbortWithStatus(http.StatusNotFound)
		return
	}

	// Ensure .cloud_reserve/.thumbnails directory exists
	thumbnailsDir := filepath.Join(cfg.Server.FileRoot, ".cloud_reserve", ".thumbnails")
	if err := os.MkdirAll(thumbnailsDir, 0755); err != nil {
		c.AbortWithStatus(http.StatusInternalServerError)
		return
	}

	// Create hash for filename based on full path
	// This uniquely links the thumbnail to the original file path
	hasher := md5.New()
	hasher.Write([]byte(fullPath))
	hashStr := hex.EncodeToString(hasher.Sum(nil))
	thumbPath := filepath.Join(thumbnailsDir, hashStr+".webp")

	// Check if thumbnail exists and is newer than the original file
	thumbStat, err := os.Stat(thumbPath)
	if err == nil && thumbStat.ModTime().After(stat.ModTime()) {
		c.File(thumbPath)
		return
	}

	// Use singleflight to prevent multiple requests from generating the same thumbnail concurrently
	_, err, _ = thumbnailGroup.Do(thumbPath, func() (interface{}, error) {
		ctx, cancel := context.WithTimeout(c.Request.Context(), cfg.Server.ThumbnailGenerationTimeout)
		defer cancel()

		sem := GetThumbnailSemaphore()
		if err := sem.Acquire(ctx); err != nil {
			return nil, err
		}
		defer sem.Release()

		if err := GeneratePhotoThumbnail(ctx, fullPath, thumbPath); err != nil {
			return nil, err
		}

		UpsertThumbnailRecord(hashStr, fullPath, false)
		return nil, nil
	})

	if err != nil {
		if errors.Is(err, context.DeadlineExceeded) || errors.Is(err, context.Canceled) {
			c.Header("Retry-After", "5")
			httpx.Err(c, http.StatusTooManyRequests, "thumbnail generation is busy, retry after a few seconds")
			return
		}
		logger.L.Error("photo thumbnail generation failed", "file", fullPath, "err", err)
		c.AbortWithStatus(http.StatusInternalServerError)
		return
	}

	c.File(thumbPath)
}

func ServePhotoPreview(c *gin.Context, cfg *config.CloudConfig) {
	relPath := c.Param("filepath")
	if rejectOwnerRecycleBinMedia(c, cfg, relPath) {
		return
	}
	fullPath, err := util.SanitizeRepoPath(cfg.Server.FileRoot, relPath)
	if err != nil {
		c.AbortWithStatus(http.StatusForbidden)
		return
	}

	stat, err := os.Stat(fullPath)
	if err != nil || stat.IsDir() {
		c.AbortWithStatus(http.StatusNotFound)
		return
	}

	previewsDir := filepath.Join(cfg.Server.FileRoot, ".cloud_reserve", ".previews")
	if err := os.MkdirAll(previewsDir, 0755); err != nil {
		c.AbortWithStatus(http.StatusInternalServerError)
		return
	}

	previewPath := filepath.Join(previewsDir, fmt.Sprintf("%s-%d-%d.webp", md5Hex(fullPath), stat.ModTime().UnixNano(), stat.Size()))

	if _, err := os.Stat(previewPath); err == nil {
		now := time.Now()
		if err := os.Chtimes(previewPath, now, now); err != nil {
			logger.L.Warn("failed to refresh preview access time", "path", previewPath, "err", err)
		}
		c.File(previewPath)
		return
	}

	_, err, _ = photoViewerPreviewGroup.Do(previewPath, func() (interface{}, error) {
		ctx, cancel := context.WithTimeout(c.Request.Context(), cfg.Server.ThumbnailGenerationTimeout)
		defer cancel()

		sem := GetThumbnailSemaphore()
		if err := sem.Acquire(ctx); err != nil {
			return nil, err
		}
		defer sem.Release()

		return nil, GeneratePhotoViewerPreview(ctx, fullPath, previewPath)
	})

	if err != nil {
		if errors.Is(err, context.DeadlineExceeded) || errors.Is(err, context.Canceled) {
			c.Header("Retry-After", "5")
			httpx.Err(c, http.StatusTooManyRequests, "photo preview generation is busy, retry after a few seconds")
			return
		}
		logger.L.Error("photo viewer preview generation failed", "file", fullPath, "err", err)
		c.AbortWithStatus(http.StatusInternalServerError)
		return
	}

	now := time.Now()
	if err := os.Chtimes(previewPath, now, now); err != nil {
		logger.L.Warn("failed to refresh preview access time", "path", previewPath, "err", err)
	}
	c.File(previewPath)
}
