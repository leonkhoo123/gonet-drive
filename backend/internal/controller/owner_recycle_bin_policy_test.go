package controller_test

import (
	"bytes"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
	"time"

	"go-file-server/internal/testutil"
	"go-file-server/internal/util"

	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func makeOwnerBinUploadRequest(t *testing.T, router *gin.Engine, accessCookie *http.Cookie, destination string) *httptest.ResponseRecorder {
	t.Helper()
	var body bytes.Buffer
	writer := multipart.NewWriter(&body)
	require.NoError(t, writer.WriteField("identifier", "owner-bin-upload"))
	require.NoError(t, writer.WriteField("destination", destination))
	require.NoError(t, writer.WriteField("filename", "uploaded.txt"))
	require.NoError(t, writer.WriteField("chunkNumber", "1"))
	require.NoError(t, writer.WriteField("totalChunks", "1"))
	part, err := writer.CreateFormFile("chunk", "uploaded.txt")
	require.NoError(t, err)
	_, err = part.Write([]byte("data"))
	require.NoError(t, err)
	require.NoError(t, writer.Close())

	req := httptest.NewRequest(http.MethodPost, "/api/user/files/upload-chunk", &body)
	req.Header.Set("Content-Type", writer.FormDataContentType())
	req.AddCookie(accessCookie)
	rec := httptest.NewRecorder()
	router.ServeHTTP(rec, req)
	return rec
}

func TestOwnerRecycleBin_ServerSideRestrictions(t *testing.T) {
	router, cfg, db := setupFileRouter(t)
	testutil.CreateTestUser(t, db, "ownerbinpolicy", "pass123", "user")
	accessCookie := testutil.LoginAndGetCookie(t, router, "ownerbinpolicy", "pass123")
	bin := util.RecycleBinPath(cfg.Server.FileRoot)
	writeTestFile(t, bin, "keep.txt", "keep content")
	writeTestFile(t, cfg.Server.FileRoot, "outside.txt", "outside content")
	require.NoError(t, os.Symlink(bin, filepath.Join(cfg.Server.FileRoot, "bin-link")))

	denied := []struct {
		name   string
		method string
		path   string
		body   interface{}
	}{
		{"create", http.MethodPost, "/api/user/files/create-folder", map[string]string{"dir": "/.cloud_delete", "folderName": "created"}},
		{"rename", http.MethodPost, "/api/user/files/rename", map[string]string{"source": "/.cloud_delete/keep.txt", "newName": "renamed.txt"}},
		{"copy source from bin", http.MethodPost, "/api/user/files/copy", map[string]interface{}{"sources": []string{"/.cloud_delete/keep.txt"}, "destDir": "/"}},
		{"copy destination to bin", http.MethodPost, "/api/user/files/copy", map[string]interface{}{"sources": []string{"outside.txt"}, "destDir": "/.cloud_delete"}},
		{"move source from bin", http.MethodPost, "/api/user/files/move", map[string]interface{}{"sources": []string{"/.cloud_delete/keep.txt"}, "destDir": "/"}},
		{"move destination to bin", http.MethodPost, "/api/user/files/move", map[string]interface{}{"sources": []string{"outside.txt"}, "destDir": "/.cloud_delete"}},
		{"soft delete", http.MethodPost, "/api/user/files/delete", map[string]interface{}{"sources": []string{"/.cloud_delete/keep.txt"}}},
		{"create through symlink", http.MethodPost, "/api/user/files/create-folder", map[string]string{"dir": "bin-link", "folderName": "created"}},
		{"create below symlink", http.MethodPost, "/api/user/files/create-folder", map[string]string{"dir": "bin-link/new/deep", "folderName": "created"}},
		{"rename through symlink", http.MethodPost, "/api/user/files/rename", map[string]string{"source": "bin-link/keep.txt", "newName": "renamed.txt"}},
	}
	for _, tc := range denied {
		t.Run(tc.name, func(t *testing.T) {
			rec := testutil.MakeAuthRequestJSON(t, router, tc.method, tc.path, tc.body, accessCookie)
			assert.Equal(t, http.StatusForbidden, rec.Code)
		})
	}

	assert.Equal(t, http.StatusForbidden, makeOwnerBinUploadRequest(t, router, accessCookie, "/.cloud_delete").Code)
	assert.Equal(t, http.StatusForbidden, makeOwnerBinUploadRequest(t, router, accessCookie, "bin-link").Code)
	assert.Equal(t, http.StatusForbidden, testutil.MakeAuthRequest(t, router, http.MethodGet, "/api/user/files/download?source=/.cloud_delete/keep.txt", nil, accessCookie).Code)

	mediaPaths := []string{
		"/api/user/document/read/file/.cloud_delete/keep.txt",
		"/api/user/photo/play/file/.cloud_delete/keep.txt",
		"/api/user/photo/thumbnail/file/.cloud_delete/keep.txt",
		"/api/user/photo/preview/file/.cloud_delete/keep.txt",
		"/api/user/video/play/file/.cloud_delete/keep.txt",
		"/api/user/video/thumbnail/file/.cloud_delete/keep.txt",
		"/api/user/music/play/file/.cloud_delete/keep.txt",
	}
	for _, mediaPath := range mediaPaths {
		rec := testutil.MakeAuthRequest(t, router, http.MethodGet, mediaPath, nil, accessCookie)
		assert.Equal(t, http.StatusForbidden, rec.Code, mediaPath)
	}
	assert.Equal(t, http.StatusForbidden, testutil.MakeAuthRequest(t, router, http.MethodGet, "/api/user/document/read/file/bin-link/keep.txt", nil, accessCookie).Code)

	// Browse/info and permanent deletion remain available to the owner.
	assert.Equal(t, http.StatusOK, testutil.MakeAuthRequest(t, router, http.MethodGet, "/api/user/files/file-list?path=/.cloud_delete", nil, accessCookie).Code)
	assert.Equal(t, http.StatusOK, testutil.MakeAuthRequestJSON(t, router, http.MethodPost, "/api/user/files/properties", map[string]interface{}{"sources": []string{"/.cloud_delete/keep.txt"}}, accessCookie).Code)
	permanent := testutil.MakeAuthRequestJSON(t, router, http.MethodPost, "/api/user/files/delete-permanent", map[string]interface{}{"sources": []string{"/.cloud_delete/keep.txt"}}, accessCookie)
	require.Equal(t, http.StatusOK, permanent.Code)
	require.Eventually(t, func() bool {
		_, err := os.Stat(filepath.Join(bin, "keep.txt"))
		return os.IsNotExist(err)
	}, 5*time.Second, 20*time.Millisecond)
	assert.NoDirExists(t, filepath.Join(bin, "created"))
	assert.Equal(t, "outside content", mustReadFile(t, filepath.Join(cfg.Server.FileRoot, "outside.txt")))
}

func TestOwnerOutsideRecycleBin_ExistingBehaviorPreserved(t *testing.T) {
	router, cfg, db := setupFileRouter(t)
	testutil.CreateTestUser(t, db, "owneroutsidebin", "pass123", "user")
	accessCookie := testutil.LoginAndGetCookie(t, router, "owneroutsidebin", "pass123")
	writeTestFile(t, cfg.Server.FileRoot, "ordinary.txt", "ordinary content")

	create := testutil.MakeAuthRequestJSON(t, router, http.MethodPost, "/api/user/files/create-folder", map[string]string{"dir": "", "folderName": "allowed"}, accessCookie)
	require.Equal(t, http.StatusOK, create.Code)
	rename := testutil.MakeAuthRequestJSON(t, router, http.MethodPost, "/api/user/files/rename", map[string]string{"source": "ordinary.txt", "newName": "renamed.txt"}, accessCookie)
	require.Equal(t, http.StatusOK, rename.Code)

	download := testutil.MakeAuthRequest(t, router, http.MethodGet, "/api/user/files/download?source=renamed.txt", nil, accessCookie)
	require.Equal(t, http.StatusOK, download.Code)
	assert.Equal(t, "ordinary content", download.Body.String())
	media := testutil.MakeAuthRequest(t, router, http.MethodGet, "/api/user/document/read/file/renamed.txt", nil, accessCookie)
	require.Equal(t, http.StatusOK, media.Code)
	assert.Equal(t, "ordinary content", media.Body.String())

	softDelete := testutil.MakeAuthRequestJSON(t, router, http.MethodPost, "/api/user/files/delete", map[string]interface{}{"sources": []string{"renamed.txt"}}, accessCookie)
	require.Equal(t, http.StatusOK, softDelete.Code)
	require.Eventually(t, func() bool {
		_, err := os.Stat(filepath.Join(cfg.Server.FileRoot, "renamed.txt"))
		return os.IsNotExist(err)
	}, 5*time.Second, 20*time.Millisecond)
}
