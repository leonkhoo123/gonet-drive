package service

import (
	"bytes"
	"context"
	"fmt"
	"image"
	"image/color"
	"image/jpeg"
	"image/png"
	"io/fs"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"go-file-server/internal/config"
	"go-file-server/internal/util"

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
	router.GET("/api/user/photo/preview/file/*filepath", func(c *gin.Context) {
		ServePhotoPreview(c, cfg)
	})
	return router
}

func createPhotoPNG(t *testing.T, path string, width, height int) {
	t.Helper()
	img := image.NewRGBA(image.Rect(0, 0, width, height))
	for y := 0; y < height; y++ {
		for x := 0; x < width; x++ {
			img.Set(x, y, color.RGBA{R: uint8(x % 256), G: uint8(y % 256), B: 128, A: 255})
		}
	}
	f, err := os.Create(path)
	require.NoError(t, err)
	defer f.Close()
	require.NoError(t, png.Encode(f, img))
}

func createOrientedJPEG(t *testing.T, path string, width, height, orientation int) {
	t.Helper()
	var buf bytes.Buffer
	require.NoError(t, jpeg.Encode(&buf, image.NewRGBA(image.Rect(0, 0, width, height)), &jpeg.Options{Quality: 90}))
	data := buf.Bytes()
	if orientation > 0 {
		exifPayload := []byte{'E', 'x', 'i', 'f', 0, 0}
		tiff := []byte{
			'I', 'I', 0x2a, 0x00, 0x08, 0x00, 0x00, 0x00,
			0x01, 0x00,
			0x12, 0x01, 0x03, 0x00, 0x01, 0x00, 0x00, 0x00,
			byte(orientation), 0x00, 0x00, 0x00,
			0x00, 0x00, 0x00, 0x00,
		}
		exifPayload = append(exifPayload, tiff...)
		segmentLength := len(exifPayload) + 2
		var out bytes.Buffer
		out.Write(data[:2])
		out.Write([]byte{0xFF, 0xE1, byte(segmentLength >> 8), byte(segmentLength)})
		out.Write(exifPayload)
		out.Write(data[2:])
		data = out.Bytes()
	}
	require.NoError(t, os.WriteFile(path, data, 0644))
}

func newPreviewTestConfig(root string) *config.CloudConfig {
	cfg := &config.CloudConfig{}
	cfg.Server.FileRoot = root
	cfg.Server.ThumbnailGenerationTimeout = 30 * time.Second
	cfg.Server.ThumbnailMaxConcurrent = 1
	return cfg
}

func TestGeneratePhotoViewerPreview_CapsLargeImage(t *testing.T) {
	dir := t.TempDir()
	srcPath := filepath.Join(dir, "large.png")
	createPhotoPNG(t, srcPath, 3000, 1500)

	previewPath := filepath.Join(dir, "preview.webp")
	require.NoError(t, GeneratePhotoViewerPreview(context.Background(), srcPath, previewPath))

	data, err := os.ReadFile(previewPath)
	require.NoError(t, err)
	require.GreaterOrEqual(t, len(data), 4)
	assert.Equal(t, "RIFF", string(data[0:4]))

	size, err := bimg.NewImage(data).Size()
	require.NoError(t, err)
	assert.Equal(t, 1920, size.Width)
	assert.Equal(t, 960, size.Height)
}

func TestGeneratePhotoViewerPreview_DoesNotEnlargeSmallImage(t *testing.T) {
	dir := t.TempDir()
	srcPath := filepath.Join(dir, "small.png")
	createPhotoPNG(t, srcPath, 800, 600)

	previewPath := filepath.Join(dir, "preview.webp")
	require.NoError(t, GeneratePhotoViewerPreview(context.Background(), srcPath, previewPath))

	data, err := os.ReadFile(previewPath)
	require.NoError(t, err)
	require.GreaterOrEqual(t, len(data), 4)
	assert.Equal(t, "RIFF", string(data[0:4]))

	size, err := bimg.NewImage(data).Size()
	require.NoError(t, err)
	assert.Equal(t, 800, size.Width)
	assert.Equal(t, 600, size.Height)
}

func TestGeneratePhotoViewerPreview_RespectsEXIFOrientation(t *testing.T) {
	dir := t.TempDir()
	srcPath := filepath.Join(dir, "oriented.jpg")
	createOrientedJPEG(t, srcPath, 2400, 1800, 6)

	previewPath := filepath.Join(dir, "preview.webp")
	require.NoError(t, GeneratePhotoViewerPreview(context.Background(), srcPath, previewPath))

	data, err := os.ReadFile(previewPath)
	require.NoError(t, err)
	require.GreaterOrEqual(t, len(data), 4)
	assert.Equal(t, "RIFF", string(data[0:4]))

	size, err := bimg.NewImage(data).Size()
	require.NoError(t, err)
	assert.Equal(t, 1440, size.Width)
	assert.Equal(t, 1920, size.Height)
}

func TestPreviewDimensions_HandlesOrientationAndExtremeAspect(t *testing.T) {
	width, height := previewDimensions(2400, 1800, 6, 1920)
	assert.Equal(t, 1440, width)
	assert.Equal(t, 1920, height)

	width, height = previewDimensions(10000, 1, 1, 1920)
	assert.Equal(t, 1920, width)
	assert.GreaterOrEqual(t, height, 1)
}

func TestServePhotoPreview_CreatesCachedPreviewWithMetadataFilename(t *testing.T) {
	dir := t.TempDir()
	srcPath := filepath.Join(dir, "photo.png")
	createPhotoPNG(t, srcPath, 800, 600)

	cfg := newPreviewTestConfig(dir)
	router := newServePhotoRouter(cfg)

	w := httptest.NewRecorder()
	router.ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/api/user/photo/preview/file/photo.png", nil))
	require.Equal(t, http.StatusOK, w.Code)
	body := w.Body.Bytes()
	require.GreaterOrEqual(t, len(body), 4)
	assert.Equal(t, "RIFF", string(body[0:4]))

	stat, err := os.Stat(srcPath)
	require.NoError(t, err)
	fullPath, err := util.SanitizeRepoPath(dir, "/photo.png")
	require.NoError(t, err)
	expectedName := fmt.Sprintf("%s-%d-%d.webp", md5Hex(fullPath), stat.ModTime().UnixNano(), stat.Size())
	previewsDir := filepath.Join(dir, ".cloud_reserve", ".previews")
	entries, err := os.ReadDir(previewsDir)
	require.NoError(t, err)
	require.Len(t, entries, 1)
	assert.Equal(t, expectedName, entries[0].Name())
}

func TestServePhotoPreview_RefreshesAccessTimeOnHit(t *testing.T) {
	dir := t.TempDir()
	srcPath := filepath.Join(dir, "photo.png")
	createPhotoPNG(t, srcPath, 400, 300)

	cfg := newPreviewTestConfig(dir)
	router := newServePhotoRouter(cfg)

	w := httptest.NewRecorder()
	router.ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/api/user/photo/preview/file/photo.png", nil))
	require.Equal(t, http.StatusOK, w.Code)

	previewsDir := filepath.Join(dir, ".cloud_reserve", ".previews")
	entries, err := os.ReadDir(previewsDir)
	require.NoError(t, err)
	require.Len(t, entries, 1)
	previewPath := filepath.Join(previewsDir, entries[0].Name())

	oldTime := time.Now().Add(-48 * time.Hour)
	require.NoError(t, os.Chtimes(previewPath, oldTime, oldTime))

	before := time.Now().Add(-time.Second)
	w = httptest.NewRecorder()
	router.ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/api/user/photo/preview/file/photo.png", nil))
	require.Equal(t, http.StatusOK, w.Code)
	body := w.Body.Bytes()
	require.GreaterOrEqual(t, len(body), 4)
	assert.Equal(t, "RIFF", string(body[0:4]))

	stat, err := os.Stat(previewPath)
	require.NoError(t, err)
	assert.True(t, stat.ModTime().After(before), "cache hit should refresh preview access time")
}

func TestServePhotoPreview_NewKeyWhenSourceChanges(t *testing.T) {
	dir := t.TempDir()
	srcPath := filepath.Join(dir, "photo.png")
	createPhotoPNG(t, srcPath, 400, 300)

	cfg := newPreviewTestConfig(dir)
	router := newServePhotoRouter(cfg)

	w := httptest.NewRecorder()
	router.ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/api/user/photo/preview/file/photo.png", nil))
	require.Equal(t, http.StatusOK, w.Code)

	createPhotoPNG(t, srcPath, 500, 250)
	newModTime := time.Now().Add(2 * time.Second)
	require.NoError(t, os.Chtimes(srcPath, newModTime, newModTime))

	w = httptest.NewRecorder()
	router.ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/api/user/photo/preview/file/photo.png", nil))
	require.Equal(t, http.StatusOK, w.Code)

	stat, err := os.Stat(srcPath)
	require.NoError(t, err)
	fullPath, err := util.SanitizeRepoPath(dir, "/photo.png")
	require.NoError(t, err)
	expectedName := fmt.Sprintf("%s-%d-%d.webp", md5Hex(fullPath), stat.ModTime().UnixNano(), stat.Size())
	previewsDir := filepath.Join(dir, ".cloud_reserve", ".previews")
	entries, err := os.ReadDir(previewsDir)
	require.NoError(t, err)
	require.Len(t, entries, 2)
	names := []string{entries[0].Name(), entries[1].Name()}
	assert.Contains(t, names, expectedName)
}
