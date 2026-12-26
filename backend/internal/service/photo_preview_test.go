package service

import (
	"bytes"
	"context"
	"image"
	"image/jpeg"
	"io/fs"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"go-file-server/internal/config"

	"github.com/gin-gonic/gin"
	"github.com/h2non/bimg"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

const heicFixturePath = "testdata/sample.heic"

func requireHEIFSupport(t *testing.T) {
	t.Helper()
	if !bimg.IsTypeSupported(bimg.HEIF) {
		t.Skip("libvips built without HEIF support")
	}
}

func TestGeneratePhotoThumbnail_HEIC(t *testing.T) {
	requireHEIFSupport(t)

	thumbPath := filepath.Join(t.TempDir(), "thumb.webp")
	require.NoError(t, GeneratePhotoThumbnail(context.Background(), heicFixturePath, thumbPath))

	data, err := os.ReadFile(thumbPath)
	require.NoError(t, err)
	assert.NotEmpty(t, data)
	if len(data) >= 4 {
		assert.Equal(t, "RIFF", string(data[0:4]))
	}
}

func TestGeneratePhotoPreview_HEIC(t *testing.T) {
	requireHEIFSupport(t)

	data, err := GeneratePhotoPreview(context.Background(), heicFixturePath)
	require.NoError(t, err)
	require.NotEmpty(t, data)
	require.GreaterOrEqual(t, len(data), 4)
	assert.Equal(t, "RIFF", string(data[0:4]))

	size, err := bimg.NewImage(data).Size()
	require.NoError(t, err)
	assert.Equal(t, 320, size.Width)
	assert.Equal(t, 240, size.Height)
}

func TestServePhoto_HEIC(t *testing.T) {
	requireHEIFSupport(t)

	dir := t.TempDir()
	fixture, err := os.ReadFile(heicFixturePath)
	require.NoError(t, err)
	require.NoError(t, os.WriteFile(filepath.Join(dir, "photo.heic"), fixture, 0o644))

	cfg := &config.CloudConfig{}
	cfg.Server.FileRoot = dir
	cfg.Server.ThumbnailGenerationTimeout = 30 * time.Second
	cfg.Server.ThumbnailMaxConcurrent = 1

	router := newServePhotoRouter(cfg)
	w := httptest.NewRecorder()
	router.ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/api/user/photo/play/file/photo.heic", nil))

	assert.Equal(t, http.StatusOK, w.Code)
	assert.True(t, strings.HasPrefix(w.Header().Get("Content-Type"), "image/webp"))
	body := w.Body.Bytes()
	require.GreaterOrEqual(t, len(body), 4)
	assert.Equal(t, "RIFF", string(body[0:4]))

	var files []string
	err = filepath.WalkDir(dir, func(path string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if d.IsDir() {
			return nil
		}
		rel, err := filepath.Rel(dir, path)
		if err != nil {
			return err
		}
		files = append(files, rel)
		return nil
	})
	require.NoError(t, err)
	assert.Equal(t, []string{"photo.heic"}, files)
}

func TestServePhoto_JPEGServesOriginal(t *testing.T) {
	dir := t.TempDir()
	var buf bytes.Buffer
	require.NoError(t, jpeg.Encode(&buf, image.NewRGBA(image.Rect(0, 0, 16, 16)), nil))
	original := buf.Bytes()
	require.NoError(t, os.WriteFile(filepath.Join(dir, "photo.jpg"), original, 0o644))

	cfg := &config.CloudConfig{}
	cfg.Server.FileRoot = dir

	router := newServePhotoRouter(cfg)
	w := httptest.NewRecorder()
	router.ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/api/user/photo/play/file/photo.jpg", nil))

	assert.Equal(t, http.StatusOK, w.Code)
	assert.True(t, strings.HasPrefix(w.Header().Get("Content-Type"), "image/jpeg"))
	assert.Equal(t, original, w.Body.Bytes())
}

func TestServePhoto_HEICConditional(t *testing.T) {
	requireHEIFSupport(t)

	dir := t.TempDir()
	fixture, err := os.ReadFile(heicFixturePath)
	require.NoError(t, err)
	require.NoError(t, os.WriteFile(filepath.Join(dir, "photo.heic"), fixture, 0o644))

	cfg := &config.CloudConfig{}
	cfg.Server.FileRoot = dir
	cfg.Server.ThumbnailGenerationTimeout = 30 * time.Second
	cfg.Server.ThumbnailMaxConcurrent = 1

	router := newServePhotoRouter(cfg)

	w := httptest.NewRecorder()
	router.ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/api/user/photo/play/file/photo.heic", nil))
	require.Equal(t, http.StatusOK, w.Code)
	etag := w.Header().Get("ETag")
	require.NotEmpty(t, etag)
	lastModified := w.Header().Get("Last-Modified")
	require.NotEmpty(t, lastModified)
	body := w.Body.Bytes()
	require.GreaterOrEqual(t, len(body), 4)
	assert.Equal(t, "RIFF", string(body[0:4]))

	req := httptest.NewRequest(http.MethodGet, "/api/user/photo/play/file/photo.heic", nil)
	req.Header.Set("If-None-Match", etag)
	w = httptest.NewRecorder()
	router.ServeHTTP(w, req)
	assert.Equal(t, http.StatusNotModified, w.Code)
	assert.Empty(t, w.Body.Bytes())

	req = httptest.NewRequest(http.MethodGet, "/api/user/photo/play/file/photo.heic", nil)
	req.Header.Set("If-Modified-Since", lastModified)
	w = httptest.NewRecorder()
	router.ServeHTTP(w, req)
	assert.Equal(t, http.StatusNotModified, w.Code)
	assert.Empty(t, w.Body.Bytes())
}

func TestServePhoto_HEIF(t *testing.T) {
	requireHEIFSupport(t)

	dir := t.TempDir()
	fixture, err := os.ReadFile(heicFixturePath)
	require.NoError(t, err)
	require.NoError(t, os.WriteFile(filepath.Join(dir, "photo.heif"), fixture, 0o644))

	cfg := &config.CloudConfig{}
	cfg.Server.FileRoot = dir
	cfg.Server.ThumbnailGenerationTimeout = 30 * time.Second
	cfg.Server.ThumbnailMaxConcurrent = 1

	router := newServePhotoRouter(cfg)
	w := httptest.NewRecorder()
	router.ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/api/user/photo/play/file/photo.heif", nil))

	assert.Equal(t, http.StatusOK, w.Code)
	assert.True(t, strings.HasPrefix(w.Header().Get("Content-Type"), "image/webp"))
	body := w.Body.Bytes()
	require.GreaterOrEqual(t, len(body), 4)
	assert.Equal(t, "RIFF", string(body[0:4]))
}

func newServePhotoRouter(cfg *config.CloudConfig) *gin.Engine {
	gin.SetMode(gin.TestMode)
	router := gin.New()
	router.GET("/api/user/photo/play/file/*filepath", func(c *gin.Context) {
		ServePhoto(c, cfg)
	})
	return router
}
