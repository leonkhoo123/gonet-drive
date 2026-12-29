package controller_test

import (
	"bytes"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"go-file-server/internal/testutil"
	"go-file-server/internal/util"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestShareModify_CannotMutateAuthorizedRootOrInternalRoots(t *testing.T) {
	fix := setupShareFileRouterForPath(t, "modify", "/")
	writeTestFile(t, fix.WorkDir, "root-marker.txt", "repository root")
	writeTestFile(t, util.RecycleBinPath(fix.WorkDir), "bin-secret.txt", "recycle bin")
	writeTestFile(t, filepath.Join(fix.WorkDir, ".cloud_reserve"), "internal.txt", "internal")

	destructiveRequests := []struct {
		name   string
		method string
		path   string
		body   interface{}
	}{
		{"permanent delete root", http.MethodPost, "/api/share/file/delete-permanent", map[string]interface{}{"sources": []string{"/"}}},
		{"permanent delete empty root", http.MethodPost, "/api/share/file/delete-permanent", map[string]interface{}{"sources": []string{""}}},
		{"permanent delete dot root", http.MethodPost, "/api/share/file/delete-permanent", map[string]interface{}{"sources": []string{"."}}},
		{"permanent delete physical root", http.MethodPost, "/api/share/file/delete-permanent", map[string]interface{}{"sources": []string{fix.WorkDir}}},
		{"soft delete root", http.MethodPost, "/api/share/file/delete", map[string]interface{}{"sources": []string{"/"}}},
		{"soft delete empty root", http.MethodPost, "/api/share/file/delete", map[string]interface{}{"sources": []string{""}}},
		{"rename root", http.MethodPost, "/api/share/file/rename", map[string]string{"source": "/", "newName": "renamed-repository"}},
		{"rename empty root", http.MethodPost, "/api/share/file/rename", map[string]string{"source": "", "newName": "renamed-repository"}},
		{"rename physical root", http.MethodPost, "/api/share/file/rename", map[string]string{"source": fix.WorkDir, "newName": "renamed-repository"}},
		{"copy root", http.MethodPost, "/api/share/file/copy", map[string]interface{}{"sources": []string{"/"}, "destDir": "shared_subdir/nested"}},
		{"move root", http.MethodPost, "/api/share/file/move", map[string]interface{}{"sources": []string{"/"}, "destDir": "shared_subdir/nested"}},
	}
	for _, tc := range destructiveRequests {
		t.Run(tc.name, func(t *testing.T) {
			rec := makeShareFileReq(t, fix, tc.method, tc.path, tc.body)
			assert.Equal(t, http.StatusForbidden, rec.Code)
		})
	}

	assert.FileExists(t, filepath.Join(fix.WorkDir, "root-marker.txt"))
	assert.FileExists(t, filepath.Join(fix.WorkDir, "readme.txt"))
	assert.FileExists(t, filepath.Join(util.RecycleBinPath(fix.WorkDir), "bin-secret.txt"))
	assert.FileExists(t, filepath.Join(fix.WorkDir, ".cloud_reserve", "internal.txt"))

	internalRequests := []struct {
		name   string
		method string
		path   string
		body   interface{}
	}{
		{"create in reserve", http.MethodPost, "/api/share/file/create-folder", map[string]string{"dir": ".cloud_reserve", "folderName": "created"}},
		{"create in legacy bin", http.MethodPost, "/api/share/file/create-folder", map[string]string{"dir": ".cloud_delete", "folderName": "created"}},
		{"rename reserve", http.MethodPost, "/api/share/file/rename", map[string]string{"source": ".cloud_reserve", "newName": "renamed"}},
		{"delete reserve", http.MethodPost, "/api/share/file/delete-permanent", map[string]interface{}{"sources": []string{".cloud_reserve"}}},
		{"copy into reserve", http.MethodPost, "/api/share/file/copy", map[string]interface{}{"sources": []string{"root-marker.txt"}, "destDir": ".cloud_reserve"}},
		{"move into legacy bin", http.MethodPost, "/api/share/file/move", map[string]interface{}{"sources": []string{"root-marker.txt"}, "destDir": ".cloud_delete"}},
	}
	for _, tc := range internalRequests {
		t.Run(tc.name, func(t *testing.T) {
			rec := makeShareFileReq(t, fix, tc.method, tc.path, tc.body)
			assert.Equal(t, http.StatusForbidden, rec.Code)
		})
	}

	for _, destination := range []string{".cloud_reserve", ".cloud_delete", fix.WorkDir} {
		rec := makeShareFileMultipartReq(t, fix, http.MethodPost, "/api/share/file/upload-chunk", destination, []byte("data"))
		assert.Equal(t, http.StatusForbidden, rec.Code, "upload destination %q", destination)
	}

	// Legitimate children and creation/upload in the authorized root still work.
	rec := makeShareFileReq(t, fix, http.MethodPost, "/api/share/file/create-folder", map[string]string{"dir": "", "folderName": "legitimate"})
	require.Equal(t, http.StatusOK, rec.Code)
	require.DirExists(t, filepath.Join(fix.WorkDir, "legitimate"))

	rec = makeShareFileMultipartReq(t, fix, http.MethodPost, "/api/share/file/upload-chunk", "", []byte("root upload"))
	require.Equal(t, http.StatusOK, rec.Code)
	assert.Equal(t, "root upload", mustReadFile(t, filepath.Join(fix.WorkDir, "testfile.txt")))

	rec = makeShareFileReq(t, fix, http.MethodPost, "/api/share/file/rename", map[string]string{"source": "root-marker.txt", "newName": "renamed-root-marker.txt"})
	require.Equal(t, http.StatusOK, rec.Code)
	assert.NoFileExists(t, filepath.Join(fix.WorkDir, "root-marker.txt"))
	assert.FileExists(t, filepath.Join(fix.WorkDir, "renamed-root-marker.txt"))

	rec = makeShareFileReq(t, fix, http.MethodPost, "/api/share/file/delete", map[string]interface{}{"sources": []string{"renamed-root-marker.txt"}})
	require.Equal(t, http.StatusOK, rec.Code)
	require.Eventually(t, func() bool {
		_, err := os.Stat(filepath.Join(fix.WorkDir, "renamed-root-marker.txt"))
		return os.IsNotExist(err)
	}, 5*time.Second, 20*time.Millisecond)
}

func TestShareModify_NonRootShareCannotEscapeToRepository(t *testing.T) {
	fix := setupShareFileRouter(t, "modify")
	requests := []struct {
		name   string
		method string
		path   string
		body   interface{}
	}{
		{"delete outside", http.MethodPost, "/api/share/file/delete", map[string]interface{}{"sources": []string{"../outside/secret.txt"}}},
		{"rename outside", http.MethodPost, "/api/share/file/rename", map[string]string{"source": "../outside/secret.txt", "newName": "stolen.txt"}},
		{"copy outside", http.MethodPost, "/api/share/file/copy", map[string]interface{}{"sources": []string{"readme.txt"}, "destDir": "../outside"}},
		{"move outside", http.MethodPost, "/api/share/file/move", map[string]interface{}{"sources": []string{"readme.txt"}, "destDir": "../outside"}},
	}
	for _, tc := range requests {
		t.Run(tc.name, func(t *testing.T) {
			rec := makeShareFileReq(t, fix, tc.method, tc.path, tc.body)
			assert.Equal(t, http.StatusForbidden, rec.Code)
		})
	}
	assert.FileExists(t, filepath.Join(fix.WorkDir, "outside", "secret.txt"))
}

func TestShareModify_SymlinkedShareRootCannotEscape(t *testing.T) {
	type requestCase struct {
		name   string
		method string
		path   string
		body   interface{}
		upload bool
	}
	cases := []requestCase{
		{name: "upload", path: "/api/share/file/upload-chunk", upload: true},
		{name: "create", method: http.MethodPost, path: "/api/share/file/create-folder", body: map[string]string{"dir": "", "folderName": "created"}},
		{name: "soft delete", method: http.MethodPost, path: "/api/share/file/delete", body: map[string]interface{}{"sources": []string{"readme.txt"}}},
		{name: "permanent delete", method: http.MethodPost, path: "/api/share/file/delete-permanent", body: map[string]interface{}{"sources": []string{"readme.txt"}}},
		{name: "rename", method: http.MethodPost, path: "/api/share/file/rename", body: map[string]string{"source": "readme.txt", "newName": "renamed.txt"}},
		{name: "copy", method: http.MethodPost, path: "/api/share/file/copy", body: map[string]interface{}{"sources": []string{"readme.txt"}, "destDir": ""}},
		{name: "move", method: http.MethodPost, path: "/api/share/file/move", body: map[string]interface{}{"sources": []string{"readme.txt"}, "destDir": "subdir"}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			fix := setupShareFileRouter(t, "modify")
			outside := t.TempDir()
			writeTestFile(t, outside, "readme.txt", "external readme")
			sharedRoot := filepath.Join(fix.WorkDir, fix.Share.Path)
			require.NoError(t, os.RemoveAll(sharedRoot))
			require.NoError(t, os.Symlink(outside, sharedRoot))

			var rec *httptest.ResponseRecorder
			if tc.upload {
				rec = makeShareFileMultipartReq(t, fix, http.MethodPost, tc.path, "", []byte("data"))
			} else {
				rec = makeShareFileReq(t, fix, tc.method, tc.path, tc.body)
			}
			assert.Equal(t, http.StatusForbidden, rec.Code)
			assert.Equal(t, "external readme", mustReadFile(t, filepath.Join(outside, "readme.txt")))
		})
	}
}

func TestShareModify_SymlinkedRootCannotAliasRepositoryRoot(t *testing.T) {
	cases := []struct {
		name   string
		method string
		path   string
		body   interface{}
		upload bool
	}{
		{name: "upload", path: "/api/share/file/upload-chunk", upload: true},
		{name: "create", method: http.MethodPost, path: "/api/share/file/create-folder", body: map[string]string{"dir": "", "folderName": "created"}},
		{name: "soft delete", method: http.MethodPost, path: "/api/share/file/delete", body: map[string]interface{}{"sources": []string{"readme.txt"}}},
		{name: "permanent delete", method: http.MethodPost, path: "/api/share/file/delete-permanent", body: map[string]interface{}{"sources": []string{"readme.txt"}}},
		{name: "rename", method: http.MethodPost, path: "/api/share/file/rename", body: map[string]string{"source": "readme.txt", "newName": "renamed.txt"}},
		{name: "copy", method: http.MethodPost, path: "/api/share/file/copy", body: map[string]interface{}{"sources": []string{"readme.txt"}, "destDir": "subdir"}},
		{name: "move", method: http.MethodPost, path: "/api/share/file/move", body: map[string]interface{}{"sources": []string{"readme.txt"}, "destDir": "subdir"}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			fix := setupShareFileRouter(t, "modify")
			sharedRoot := filepath.Join(fix.WorkDir, fix.Share.Path)
			require.NoError(t, os.RemoveAll(sharedRoot))
			writeTestFile(t, fix.WorkDir, "readme.txt", "repository content")
			writeTestFile(t, fix.WorkDir, "subdir/marker.txt", "subdir marker")
			require.NoError(t, os.Symlink(fix.WorkDir, sharedRoot))
			assert.Equal(t, http.StatusForbidden, makeShareFileReq(t, fix, http.MethodGet, "/api/share/file/list", nil).Code)
			assert.Equal(t, http.StatusForbidden, makeShareFileReq(t, fix, http.MethodPost, "/api/share/file/properties", map[string]interface{}{"sources": []string{"/"}}).Code)
			assert.Equal(t, http.StatusForbidden, makeShareFileReq(t, fix, http.MethodGet, "/api/share/file/download?source=readme.txt", nil).Code)
			assert.Equal(t, http.StatusForbidden, shareMediaRequest(t, fix, "/api/share/file/document/read/file/readme.txt").Code)

			var rec *httptest.ResponseRecorder
			if tc.upload {
				rec = makeShareFileMultipartReq(t, fix, http.MethodPost, tc.path, "", []byte("data"))
			} else {
				rec = makeShareFileReq(t, fix, tc.method, tc.path, tc.body)
			}
			assert.Equal(t, http.StatusForbidden, rec.Code)
			assert.Equal(t, "repository content", mustReadFile(t, filepath.Join(fix.WorkDir, "readme.txt")))
			assert.NoFileExists(t, filepath.Join(fix.WorkDir, "testfile.txt"))
			assert.NoDirExists(t, filepath.Join(fix.WorkDir, "created"))
		})
	}
}

func TestShareModify_SymlinkedChildrenCannotEscape(t *testing.T) {
	type requestCase struct {
		name   string
		method string
		path   string
		body   interface{}
	}
	cases := []requestCase{
		{"upload through new path", http.MethodPost, "/api/share/file/upload-chunk", nil},
		{"create through new path", http.MethodPost, "/api/share/file/create-folder", map[string]string{"dir": "escape-dir/new/deep", "folderName": "created"}},
		{"soft delete file", http.MethodPost, "/api/share/file/delete", map[string]interface{}{"sources": []string{"escape-file.txt"}}},
		{"permanent delete file", http.MethodPost, "/api/share/file/delete-permanent", map[string]interface{}{"sources": []string{"escape-file.txt"}}},
		{"rename file", http.MethodPost, "/api/share/file/rename", map[string]string{"source": "escape-file.txt", "newName": "renamed.txt"}},
		{"copy file", http.MethodPost, "/api/share/file/copy", map[string]interface{}{"sources": []string{"escape-file.txt"}, "destDir": "nested"}},
		{"copy destination", http.MethodPost, "/api/share/file/copy", map[string]interface{}{"sources": []string{"readme.txt"}, "destDir": "escape-dir/new"}},
		{"move file", http.MethodPost, "/api/share/file/move", map[string]interface{}{"sources": []string{"escape-file.txt"}, "destDir": "nested"}},
		{"move destination", http.MethodPost, "/api/share/file/move", map[string]interface{}{"sources": []string{"readme.txt"}, "destDir": "escape-dir/new"}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			fix := setupShareFileRouter(t, "modify")
			outside := t.TempDir()
			writeTestFile(t, outside, "secret.txt", "external secret")
			sharedRoot := filepath.Join(fix.WorkDir, fix.Share.Path)
			require.NoError(t, os.Symlink(outside, filepath.Join(sharedRoot, "escape-dir")))
			require.NoError(t, os.Symlink(filepath.Join(outside, "secret.txt"), filepath.Join(sharedRoot, "escape-file.txt")))

			var rec *httptest.ResponseRecorder
			if tc.name == "upload through new path" {
				rec = makeShareFileMultipartReq(t, fix, http.MethodPost, tc.path, "escape-dir/new", []byte("data"))
			} else {
				rec = makeShareFileReq(t, fix, tc.method, tc.path, tc.body)
			}
			assert.Equal(t, http.StatusForbidden, rec.Code)
			assert.Equal(t, "external secret", mustReadFile(t, filepath.Join(outside, "secret.txt")))
			assert.NoFileExists(t, filepath.Join(outside, "testfile.txt"))
			assert.NoDirExists(t, filepath.Join(outside, "new"))
		})
	}
}

func TestShareFiles_ConsecutiveDotFilenamesAndDecodedTraversal(t *testing.T) {
	fix := setupShareFileRouter(t, "modify")
	sharedRoot := filepath.Join(fix.WorkDir, fix.Share.Path)
	writeTestFile(t, sharedRoot, "my..file.txt", "dot filename content")
	writeTestFile(t, sharedRoot, "foo..bar", "double dot folder name")

	list := makeShareFileReq(t, fix, http.MethodGet, "/api/share/file/list", nil)
	require.Equal(t, http.StatusOK, list.Code)
	items := fileListItemsByName(t, testutil.DecodeData(t, list))
	assert.Contains(t, items, "my..file.txt")
	assert.Contains(t, items, "foo..bar")

	download := makeShareFileReq(t, fix, http.MethodGet, "/api/share/file/download?source=my..file.txt", nil)
	require.Equal(t, http.StatusOK, download.Code)
	assert.Equal(t, "dot filename content", download.Body.String())

	media := shareMediaRequest(t, fix, "/api/share/file/document/read/file/my..file.txt")
	require.Equal(t, http.StatusOK, media.Code)
	assert.Equal(t, "dot filename content", media.Body.String())

	properties := makeShareFileReq(t, fix, http.MethodPost, "/api/share/file/properties", map[string]interface{}{"sources": []string{"my..file.txt"}})
	require.Equal(t, http.StatusOK, properties.Code)

	create := makeShareFileReq(t, fix, http.MethodPost, "/api/share/file/create-folder", map[string]string{"dir": "", "folderName": "my..folder"})
	require.Equal(t, http.StatusOK, create.Code)
	assert.DirExists(t, filepath.Join(sharedRoot, "my..folder"))

	upload := makeNamedShareUploadReq(t, fix, "", "my..upload.txt", []byte("dot upload"))
	require.Equal(t, http.StatusOK, upload.Code)
	assert.Equal(t, "dot upload", mustReadFile(t, filepath.Join(sharedRoot, "my..upload.txt")))

	for _, requested := range []string{
		"/api/share/file/list?path=nested/../outside",
		"/api/share/file/list?path=%2e%2e%2foutside",
		"/api/share/file/download?source=nested/../outside/secret.txt",
	} {
		rec := makeShareFileReq(t, fix, http.MethodGet, requested, nil)
		assert.Equal(t, http.StatusForbidden, rec.Code, requested)
	}
}

func TestShareUpload_FinalSymlinkCannotEscape(t *testing.T) {
	fix := setupShareFileRouter(t, "modify")
	outside := t.TempDir()
	writeTestFile(t, outside, "secret.txt", "external secret")
	sharedRoot := filepath.Join(fix.WorkDir, fix.Share.Path)
	require.NoError(t, os.Symlink(filepath.Join(outside, "secret.txt"), filepath.Join(sharedRoot, "nested", "testfile.txt")))

	rec := makeShareFileMultipartReq(t, fix, http.MethodPost, "/api/share/file/upload-chunk", "nested", []byte("overwrite"))
	assert.Equal(t, http.StatusForbidden, rec.Code)
	assert.Equal(t, "external secret", mustReadFile(t, filepath.Join(outside, "secret.txt")))
}

func TestShareMutation_DanglingAndExistingDestinationSymlinksRejected(t *testing.T) {
	fix := setupShareFileRouter(t, "modify")
	sharedRoot := filepath.Join(fix.WorkDir, fix.Share.Path)
	outside := t.TempDir()
	missing := filepath.Join(outside, "missing.txt")
	require.NoError(t, os.Symlink(missing, filepath.Join(sharedRoot, "dangling.txt")))

	upload := makeNamedShareUploadReq(t, fix, "", "dangling.txt", []byte("data"))
	assert.Equal(t, http.StatusForbidden, upload.Code)
	assert.NoFileExists(t, missing)

	writeTestFile(t, outside, "secret.txt", "external secret")
	require.NoError(t, os.Symlink(filepath.Join(outside, "secret.txt"), filepath.Join(sharedRoot, "existing-target.txt")))
	rename := makeShareFileReq(t, fix, http.MethodPost, "/api/share/file/rename", map[string]string{"source": "readme.txt", "newName": "existing-target.txt"})
	assert.Equal(t, http.StatusForbidden, rename.Code)

	require.NoError(t, os.Symlink(outside, filepath.Join(sharedRoot, "existing-directory")))
	create := makeShareFileReq(t, fix, http.MethodPost, "/api/share/file/create-folder", map[string]string{"dir": "", "folderName": "existing-directory"})
	assert.Equal(t, http.StatusForbidden, create.Code)
	assert.Equal(t, "external secret", mustReadFile(t, filepath.Join(outside, "secret.txt")))
}

func TestShareModify_InternalAbsoluteSymlinksRemainUsable(t *testing.T) {
	t.Run("upload create download rename and delete", func(t *testing.T) {
		fix := setupShareFileRouter(t, "modify")
		sharedRoot := filepath.Join(fix.WorkDir, fix.Share.Path)
		nested := filepath.Join(sharedRoot, "nested")
		inside := filepath.Join(sharedRoot, "inside.txt")
		require.NoError(t, os.WriteFile(inside, []byte("inside content"), 0o644))
		require.NoError(t, os.Symlink(nested, filepath.Join(sharedRoot, "nested-link")))
		require.NoError(t, os.Symlink(inside, filepath.Join(sharedRoot, "inside-link.txt")))

		rec := makeShareFileMultipartReq(t, fix, http.MethodPost, "/api/share/file/upload-chunk", "nested-link", []byte("through link"))
		require.Equal(t, http.StatusOK, rec.Code)
		assert.Equal(t, "through link", mustReadFile(t, filepath.Join(nested, "testfile.txt")))

		rec = makeShareFileReq(t, fix, http.MethodPost, "/api/share/file/create-folder", map[string]string{"dir": "nested-link", "folderName": "created-via-link"})
		require.Equal(t, http.StatusOK, rec.Code)
		require.DirExists(t, filepath.Join(nested, "created-via-link"))

		rec = makeShareFileReq(t, fix, http.MethodGet, "/api/share/file/download?source=inside-link.txt", nil)
		require.Equal(t, http.StatusOK, rec.Code)
		assert.Equal(t, "inside content", rec.Body.String())

		rec = makeShareFileReq(t, fix, http.MethodPost, "/api/share/file/rename", map[string]string{"source": "inside-link.txt", "newName": "renamed-inside-link.txt"})
		require.Equal(t, http.StatusOK, rec.Code)
		assert.Equal(t, "inside content", mustReadFile(t, inside))

		rec = makeShareFileReq(t, fix, http.MethodPost, "/api/share/file/delete-permanent", map[string]interface{}{"sources": []string{"renamed-inside-link.txt"}})
		require.Equal(t, http.StatusOK, rec.Code)
		require.Eventually(t, func() bool {
			_, err := os.Lstat(filepath.Join(sharedRoot, "renamed-inside-link.txt"))
			return os.IsNotExist(err)
		}, 5*time.Second, 20*time.Millisecond)
		assert.Equal(t, "inside content", mustReadFile(t, inside))
	})

	for _, operation := range []string{"copy", "move"} {
		t.Run(operation+" through internal directory symlink", func(t *testing.T) {
			fix := setupShareFileRouter(t, "modify")
			sharedRoot := filepath.Join(fix.WorkDir, fix.Share.Path)
			inside := filepath.Join(sharedRoot, "inside.txt")
			require.NoError(t, os.WriteFile(inside, []byte("inside content"), 0o644))
			require.NoError(t, os.Symlink(filepath.Join(sharedRoot, "nested"), filepath.Join(sharedRoot, "nested-link")))

			rec := makeShareFileReq(t, fix, http.MethodPost, "/api/share/file/"+operation, map[string]interface{}{"sources": []string{"inside.txt"}, "destDir": "nested-link"})
			require.Equal(t, http.StatusOK, rec.Code)
			require.Eventually(t, func() bool {
				_, err := os.Stat(filepath.Join(sharedRoot, "nested", "inside.txt"))
				return err == nil
			}, 5*time.Second, 20*time.Millisecond)
			if operation == "move" {
				assert.NoFileExists(t, inside)
			}
		})
	}
}

func makeNamedShareUploadReq(t *testing.T, fix *shareFileFixture, destination, filename string, data []byte) *httptest.ResponseRecorder {
	t.Helper()
	var body bytes.Buffer
	writer := multipart.NewWriter(&body)
	require.NoError(t, writer.WriteField("identifier", "named-upload"))
	require.NoError(t, writer.WriteField("destination", destination))
	require.NoError(t, writer.WriteField("filename", filename))
	require.NoError(t, writer.WriteField("chunkNumber", "1"))
	require.NoError(t, writer.WriteField("totalChunks", "1"))
	part, err := writer.CreateFormFile("chunk", filename)
	require.NoError(t, err)
	_, err = part.Write(data)
	require.NoError(t, err)
	require.NoError(t, writer.Close())

	req := httptest.NewRequest(http.MethodPost, "/api/share/file/upload-chunk", &body)
	req.Header.Set("Content-Type", writer.FormDataContentType())
	req.AddCookie(&http.Cookie{Name: "shareJwt_" + fix.Share.ID, Value: fix.ShareJWT, Path: "/"})
	q := req.URL.Query()
	q.Set("share_id", fix.Share.ID)
	req.URL.RawQuery = q.Encode()
	rec := httptest.NewRecorder()
	fix.Router.ServeHTTP(rec, req)
	return rec
}

func mustReadFile(t *testing.T, filePath string) string {
	t.Helper()
	content, err := os.ReadFile(filePath)
	require.NoError(t, err)
	return string(content)
}

func TestShareUpload_DestinationInspectionIOErrorReturns500(t *testing.T) {
	fix := setupShareFileRouter(t, "modify")
	rec := makeNamedShareUploadReq(t, fix, "", strings.Repeat("a", 300)+".txt", []byte("data"))
	assert.Equal(t, http.StatusInternalServerError, rec.Code)
	assert.Contains(t, rec.Body.String(), "Failed to inspect upload destination")
}
