package controller_test

import (
	"bytes"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"

	"go-file-server/internal/testutil"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func makeOwnerUploadRequest(t *testing.T, handler http.Handler, cookie *http.Cookie, destination, filename string, data []byte) *httptest.ResponseRecorder {
	t.Helper()
	var body bytes.Buffer
	writer := multipart.NewWriter(&body)
	require.NoError(t, writer.WriteField("identifier", "owner-symlink-"+filename))
	require.NoError(t, writer.WriteField("status", "end"))
	require.NoError(t, writer.WriteField("destination", destination))
	require.NoError(t, writer.WriteField("filename", filename))
	require.NoError(t, writer.WriteField("chunkNumber", "1"))
	require.NoError(t, writer.WriteField("totalChunks", "1"))
	part, err := writer.CreateFormFile("chunk", filename)
	require.NoError(t, err)
	_, err = part.Write(data)
	require.NoError(t, err)
	require.NoError(t, writer.Close())

	req := httptest.NewRequest(http.MethodPost, "/api/user/files/upload-chunk", &body)
	req.Header.Set("Content-Type", writer.FormDataContentType())
	req.AddCookie(cookie)
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	return rec
}

func TestOwnerMutations_RejectSymlinkEscapes(t *testing.T) {
	router, cfg, db := setupFileRouter(t)
	testutil.CreateTestUser(t, db, "ownerlinks", "pass123", "user")
	cookie := testutil.LoginAndGetCookie(t, router, "ownerlinks", "pass123")

	root := cfg.Server.FileRoot
	outside := t.TempDir()
	secret := filepath.Join(outside, "secret.txt")
	require.NoError(t, os.WriteFile(secret, []byte("outside secret"), 0o644))
	require.NoError(t, os.Symlink(secret, filepath.Join(root, "escape.txt")))
	require.NoError(t, os.Symlink(outside, filepath.Join(root, "escape-dir")))

	writeTestFile(t, root, "ordinary.txt", "ordinary")
	writeTestFile(t, root, "source-dir/leak.txt", "placeholder")
	require.NoError(t, os.Remove(filepath.Join(root, "source-dir/leak.txt")))
	require.NoError(t, os.Symlink(secret, filepath.Join(root, "source-dir/leak.txt")))
	require.NoError(t, os.MkdirAll(filepath.Join(root, "dest"), 0o755))

	// Copying a directory containing an escaping symlink must fail without
	// touching the outside target or creating a destination copy.
	rec := testutil.MakeAuthRequestJSON(t, router, http.MethodPost, "/api/user/files/copy", map[string]interface{}{
		"sources": []string{"/source-dir"},
		"destDir": "/dest",
	}, cookie)
	require.Equal(t, http.StatusOK, rec.Code)
	waitForJobQueue(t)
	assert.NoFileExists(t, filepath.Join(root, "dest", "source-dir"))
	assert.Equal(t, "outside secret", mustReadFile(t, secret))

	// Copying through a destination symlink escaping the repository is rejected.
	rec = testutil.MakeAuthRequestJSON(t, router, http.MethodPost, "/api/user/files/copy", map[string]interface{}{
		"sources": []string{"/ordinary.txt"},
		"destDir": "/escape-dir/new",
	}, cookie)
	require.Equal(t, http.StatusOK, rec.Code)
	waitForJobQueue(t)
	assert.NoDirExists(t, filepath.Join(outside, "new"))

	// Moving a directory containing an escaping symlink is rejected.
	rec = testutil.MakeAuthRequestJSON(t, router, http.MethodPost, "/api/user/files/move", map[string]interface{}{
		"sources": []string{"/source-dir"},
		"destDir": "/dest",
	}, cookie)
	require.Equal(t, http.StatusOK, rec.Code)
	waitForJobQueue(t)
	assert.DirExists(t, filepath.Join(root, "source-dir"))
	assert.NoDirExists(t, filepath.Join(root, "dest", "source-dir"))
	assert.Equal(t, "outside secret", mustReadFile(t, secret))

	// Creating a folder through an escaping directory symlink is rejected.
	rec = testutil.MakeAuthRequestJSON(t, router, http.MethodPost, "/api/user/files/create-folder", map[string]string{
		"dir":        "escape-dir/new/deep",
		"folderName": "created",
	}, cookie)
	assert.NotEqual(t, http.StatusOK, rec.Code)
	assert.NoDirExists(t, filepath.Join(outside, "new"))

	// Renaming onto an existing escaping destination symlink is rejected.
	rec = testutil.MakeAuthRequestJSON(t, router, http.MethodPost, "/api/user/files/rename", map[string]string{
		"source":  "/ordinary.txt",
		"newName": "escape.txt",
	}, cookie)
	assert.NotEqual(t, http.StatusOK, rec.Code)
	assert.FileExists(t, filepath.Join(root, "ordinary.txt"))
	assert.Equal(t, "outside secret", mustReadFile(t, secret))

	// Uploading onto escaping and dangling destination symlinks must not follow
	// them or create files outside the repository.
	rec = makeOwnerUploadRequest(t, router, cookie, "/", "escape.txt", []byte("overwrite"))
	assert.Equal(t, http.StatusBadRequest, rec.Code)
	assert.Equal(t, "outside secret", mustReadFile(t, secret))

	missing := filepath.Join(outside, "missing.txt")
	require.NoError(t, os.Symlink(missing, filepath.Join(root, "dangling.txt")))
	rec = makeOwnerUploadRequest(t, router, cookie, "/", "dangling.txt", []byte("create"))
	assert.Equal(t, http.StatusBadRequest, rec.Code)
	assert.NoFileExists(t, missing)

	// Permanent deletion removes the symlink entry instead of its outside target.
	require.NoError(t, os.Symlink(secret, filepath.Join(root, "delete-link.txt")))
	rec = testutil.MakeAuthRequestJSON(t, router, http.MethodPost, "/api/user/files/delete-permanent", map[string]interface{}{
		"sources": []string{"/delete-link.txt"},
	}, cookie)
	require.Equal(t, http.StatusOK, rec.Code)
	waitForJobQueue(t)
	assert.NoFileExists(t, filepath.Join(root, "delete-link.txt"))
	assert.Equal(t, "outside secret", mustReadFile(t, secret))
}

func TestOwnerOperations_InternalAbsoluteSymlinksRemainUsable(t *testing.T) {
	router, cfg, db := setupFileRouter(t)
	testutil.CreateTestUser(t, db, "ownerinternal", "pass123", "user")
	cookie := testutil.LoginAndGetCookie(t, router, "ownerinternal", "pass123")

	root := cfg.Server.FileRoot
	target := writeTestFile(t, root, "nested/target.txt", "internal content")
	require.NoError(t, os.Symlink(target, filepath.Join(root, "target-link.txt")))
	require.NoError(t, os.Symlink(filepath.Join(root, "nested"), filepath.Join(root, "nested-link")))
	require.NoError(t, os.MkdirAll(filepath.Join(root, "dest"), 0o755))

	rec := makeOwnerUploadRequest(t, router, cookie, "/nested-link", "uploaded.txt", []byte("via link"))
	require.Equal(t, http.StatusOK, rec.Code)
	assert.Equal(t, "via link", mustReadFile(t, filepath.Join(root, "nested", "uploaded.txt")))

	rec = testutil.MakeAuthRequestJSON(t, router, http.MethodPost, "/api/user/files/copy", map[string]interface{}{
		"sources": []string{"/target-link.txt"},
		"destDir": "/dest",
	}, cookie)
	require.Equal(t, http.StatusOK, rec.Code)
	waitForJobQueue(t)
	assert.Equal(t, "internal content", mustReadFile(t, filepath.Join(root, "dest", "target-link.txt")))

	rec = testutil.MakeAuthRequestJSON(t, router, http.MethodPost, "/api/user/files/rename", map[string]string{
		"source":  "/target-link.txt",
		"newName": "renamed-link.txt",
	}, cookie)
	require.Equal(t, http.StatusOK, rec.Code)
	assert.NoFileExists(t, filepath.Join(root, "target-link.txt"))
	linkInfo, err := os.Lstat(filepath.Join(root, "renamed-link.txt"))
	require.NoError(t, err)
	assert.NotZero(t, linkInfo.Mode()&os.ModeSymlink)
	assert.Equal(t, "internal content", mustReadFile(t, target))
}
