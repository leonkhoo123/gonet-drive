package controller_test

import (
	"crypto/md5"
	"encoding/hex"
	"fmt"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"go-file-server/internal/config"
	"go-file-server/internal/middleware"
	"go-file-server/internal/testutil"
	"go-file-server/internal/util"

	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func specialMediaNames(extension string) []string {
	return []string{
		"literal%20" + extension,
		"literal%2F" + extension,
		"literal#" + extension,
		"literal?" + extension,
		"space name" + extension,
		"日本語 文件" + extension,
	}
}

func requestReturnedURL(t *testing.T, router *gin.Engine, rawURL string, accessCookie *http.Cookie, shareToken string) *httptest.ResponseRecorder {
	t.Helper()
	req := httptest.NewRequest(http.MethodGet, rawURL, nil)
	if accessCookie != nil {
		req.AddCookie(accessCookie)
	}
	if shareToken != "" {
		req.Header.Set("Authorization", "Bearer "+shareToken)
	}
	rec := httptest.NewRecorder()
	router.ServeHTTP(rec, req)
	return rec
}

func prepareCachedThumbnail(t *testing.T, repoRoot, filePath, content string) {
	t.Helper()
	thumbnailDir := filepath.Join(repoRoot, util.CloudReserveDirName, ".thumbnails")
	require.NoError(t, os.MkdirAll(thumbnailDir, 0o755))
	hash := md5.Sum([]byte(filePath))
	thumbnailPath := filepath.Join(thumbnailDir, hex.EncodeToString(hash[:])+".webp")
	require.NoError(t, os.WriteFile(thumbnailPath, []byte(content), 0o644))
	require.NoError(t, os.Chtimes(filePath, time.Now().Add(-time.Hour), time.Now().Add(-time.Hour)))
}

func prepareCachedPreview(t *testing.T, repoRoot, filePath, content string) {
	t.Helper()
	previewsDir := filepath.Join(repoRoot, util.CloudReserveDirName, ".previews")
	require.NoError(t, os.MkdirAll(previewsDir, 0o755))
	stat, err := os.Stat(filePath)
	require.NoError(t, err)
	absPath, err := filepath.Abs(filePath)
	require.NoError(t, err)
	hash := md5.Sum([]byte(absPath))
	previewPath := filepath.Join(previewsDir, fmt.Sprintf("%s-%d-%d.webp", hex.EncodeToString(hash[:]), stat.ModTime().UnixNano(), stat.Size()))
	require.NoError(t, os.WriteFile(previewPath, []byte(content), 0o644))
}

func TestOwnerMediaURLs_RoundTripLiteralSpecialFilenames(t *testing.T) {
	router, cfg, db := setupFileRouter(t)
	testutil.CreateTestUser(t, db, "mediaowner", "pass123", "user")
	accessCookie := testutil.LoginAndGetCookie(t, router, "mediaowner", "pass123")

	textNames := specialMediaNames(".txt")
	photoNames := specialMediaNames(".png")
	for _, name := range textNames {
		writeTestFile(t, cfg.Server.FileRoot, name, "text:"+name)
	}
	for _, name := range photoNames {
		filePath := writeTestFile(t, cfg.Server.FileRoot, name, "photo:"+name)
		prepareCachedThumbnail(t, cfg.Server.FileRoot, filePath, "thumbnail:"+name)
		prepareCachedPreview(t, cfg.Server.FileRoot, filePath, "preview:"+name)
	}
	videoName := "literal%2F movie?.mp4"
	videoPath := writeTestFile(t, cfg.Server.FileRoot, videoName, "video:"+videoName)
	prepareCachedThumbnail(t, cfg.Server.FileRoot, videoPath, "video-thumbnail:"+videoName)
	musicName := "music #? %20 音.mp3"
	writeTestFile(t, cfg.Server.FileRoot, musicName, "music:"+musicName)

	list := testutil.MakeAuthRequest(t, router, http.MethodGet, "/api/user/files/file-list?path=/", nil, accessCookie)
	require.Equal(t, http.StatusOK, list.Code)
	items := fileListItemsByName(t, testutil.DecodeData(t, list))

	for _, name := range textNames {
		item := items[name]
		require.NotNil(t, item)
		rec := requestReturnedURL(t, router, item["url"].(string), accessCookie, "")
		require.Equal(t, http.StatusOK, rec.Code, "text URL %q", item["url"])
		assert.Equal(t, "text:"+name, rec.Body.String())
	}
	for _, name := range photoNames {
		item := items[name]
		require.NotNil(t, item)
		mediaURL := item["url"].(string)
		rec := requestReturnedURL(t, router, mediaURL, accessCookie, "")
		require.Equal(t, http.StatusOK, rec.Code, "photo URL %q", mediaURL)
		assert.Equal(t, "photo:"+name, rec.Body.String())

		thumbnailURL := strings.Replace(mediaURL, "/photo/play/", "/photo/thumbnail/", 1)
		require.NotEqual(t, mediaURL, thumbnailURL)
		thumbnail := requestReturnedURL(t, router, thumbnailURL, accessCookie, "")
		require.Equal(t, http.StatusOK, thumbnail.Code, "thumbnail URL %q", thumbnailURL)
		assert.Equal(t, "thumbnail:"+name, thumbnail.Body.String())

		previewURL := strings.Replace(mediaURL, "/photo/play/", "/photo/preview/", 1)
		require.NotEqual(t, mediaURL, previewURL)
		preview := requestReturnedURL(t, router, previewURL, accessCookie, "")
		require.Equal(t, http.StatusOK, preview.Code, "preview URL %q", previewURL)
		assert.Equal(t, "preview:"+name, preview.Body.String())
	}

	videoItem := items[videoName]
	require.NotNil(t, videoItem)
	videoURL := videoItem["url"].(string)
	video := requestReturnedURL(t, router, videoURL, accessCookie, "")
	require.Equal(t, http.StatusOK, video.Code)
	assert.Equal(t, "video:"+videoName, video.Body.String())
	videoThumbnailURL := strings.Replace(videoURL, "/video/play/", "/video/thumbnail/", 1)
	videoThumbnail := requestReturnedURL(t, router, videoThumbnailURL, accessCookie, "")
	require.Equal(t, http.StatusOK, videoThumbnail.Code)
	assert.Equal(t, "video-thumbnail:"+videoName, videoThumbnail.Body.String())

	musicItem := items[musicName]
	require.NotNil(t, musicItem)
	music := requestReturnedURL(t, router, musicItem["url"].(string), accessCookie, "")
	require.Equal(t, http.StatusOK, music.Code)
	assert.Equal(t, "music:"+musicName, music.Body.String())
}

func TestShareMediaURLs_RoundTripLiteralSpecialFilenamesAndShareID(t *testing.T) {
	fix := setupShareFileRouter(t, "view")
	specialShareID := "share #%2F?& 雪"
	_, err := config.DB.Exec(`UPDATE sharing_info SET id = ? WHERE id = ?`, specialShareID, fix.Share.ID)
	require.NoError(t, err)
	fix.Share.ID = specialShareID
	token, err := middleware.GenerateShareJWT(fix.Auth.JWT, fix.Share.ID, fix.Share.Path, "view", config.AppConfig.Auth.ShareJwtMaxAge)
	require.NoError(t, err)
	fix.ShareJWT = token

	sharedRoot := filepath.Join(fix.WorkDir, fix.Share.Path)
	textNames := specialMediaNames(".txt")
	photoNames := specialMediaNames(".png")
	for _, name := range textNames {
		writeTestFile(t, sharedRoot, name, "text:"+name)
	}
	for _, name := range photoNames {
		filePath := writeTestFile(t, sharedRoot, name, "photo:"+name)
		prepareCachedThumbnail(t, fix.WorkDir, filePath, "thumbnail:"+name)
		prepareCachedPreview(t, fix.WorkDir, filePath, "preview:"+name)
	}

	listURL := "/api/share/file/list?share_id=" + url.QueryEscape(specialShareID)
	list := requestReturnedURL(t, fix.Router, listURL, nil, fix.ShareJWT)
	require.Equal(t, http.StatusOK, list.Code)
	items := fileListItemsByName(t, testutil.DecodeData(t, list))

	for _, name := range textNames {
		item := items[name]
		require.NotNil(t, item)
		mediaURL := item["url"].(string)
		parsed, parseErr := url.Parse(mediaURL)
		require.NoError(t, parseErr)
		assert.Equal(t, specialShareID, parsed.Query().Get("share_id"))
		assert.Len(t, parsed.Query(), 1, "share_id characters must not become extra query parameters")

		rec := requestReturnedURL(t, fix.Router, mediaURL, nil, fix.ShareJWT)
		require.Equal(t, http.StatusOK, rec.Code, "share text URL %q", mediaURL)
		assert.Equal(t, "text:"+name, rec.Body.String())
	}
	for _, name := range photoNames {
		item := items[name]
		require.NotNil(t, item)
		mediaURL := item["url"].(string)
		rec := requestReturnedURL(t, fix.Router, mediaURL, nil, fix.ShareJWT)
		require.Equal(t, http.StatusOK, rec.Code, "share photo URL %q", mediaURL)
		assert.Equal(t, "photo:"+name, rec.Body.String())

		thumbnailURL := strings.Replace(mediaURL, "/photo/play/", "/photo/thumbnail/", 1)
		thumbnail := requestReturnedURL(t, fix.Router, thumbnailURL, nil, fix.ShareJWT)
		require.Equal(t, http.StatusOK, thumbnail.Code, "share thumbnail URL %q", thumbnailURL)
		assert.Equal(t, "thumbnail:"+name, thumbnail.Body.String())

		previewURL := strings.Replace(mediaURL, "/photo/play/", "/photo/preview/", 1)
		preview := requestReturnedURL(t, fix.Router, previewURL, nil, fix.ShareJWT)
		require.Equal(t, http.StatusOK, preview.Code, "share preview URL %q", previewURL)
		assert.Equal(t, "preview:"+name, preview.Body.String())
	}

	unauthorizedPreview := requestReturnedURL(t, fix.Router, "/api/share/file/photo/preview/file/missing.png?share_id="+url.QueryEscape(specialShareID), nil, "")
	assert.Equal(t, http.StatusUnauthorized, unauthorizedPreview.Code)
}
