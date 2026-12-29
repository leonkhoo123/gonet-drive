package controller_test

import (
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"go-file-server/internal/config"
	"go-file-server/internal/middleware"
	"go-file-server/internal/testutil"
	"go-file-server/internal/util"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func ordinarySharedRoot(fix *shareFileFixture) string {
	if fix.Share.Path == "/" {
		return fix.WorkDir
	}
	return filepath.Join(fix.WorkDir, filepath.FromSlash(fix.Share.Path))
}

func shareMediaRequest(t *testing.T, fix *shareFileFixture, mediaPath string) *httptest.ResponseRecorder {
	t.Helper()
	req := httptest.NewRequest(http.MethodGet, mediaPath, nil)
	cookieName := "shareJwt_" + fix.Share.ID
	req.AddCookie(&http.Cookie{Name: cookieName, Value: fix.ShareJWT, Path: "/"})
	q := req.URL.Query()
	q.Set("share_id", fix.Share.ID)
	req.URL.RawQuery = q.Encode()
	rec := httptest.NewRecorder()
	fix.Router.ServeHTTP(rec, req)
	return rec
}

func TestOrdinaryShares_RejectDirectRecycleBinAccess(t *testing.T) {
	for _, sharePath := range []string{"/", "shared_subdir"} {
		t.Run("share root "+sharePath, func(t *testing.T) {
			fix := setupShareFileRouterForPath(t, "view", sharePath)
			sharedRoot := ordinarySharedRoot(fix)
			bin := util.RecycleBinPath(fix.WorkDir)
			writeTestFile(t, bin, "bin-secret.txt", "physical recycle bin secret")
			writeTestFile(t, sharedRoot, ".cloud_delete/legacy.txt", "legacy recycle bin secret")
			writeTestFile(t, sharedRoot, "visible/nested/.cloud_delete/nested-secret.txt", "nested recycle bin secret")
			require.NoError(t, os.Symlink(bin, filepath.Join(sharedRoot, "bin-link")))

			for _, requested := range []string{".cloud_delete", "visible/nested/.cloud_delete", "bin-link", ".cloud_reserve/.cloud_delete"} {
				rec := makeShareFileReq(t, fix, http.MethodGet, "/api/share/file/list?path="+requested, nil)
				assert.Equal(t, http.StatusForbidden, rec.Code, "list path %q", requested)
				assert.NotContains(t, rec.Body.String(), "secret")
			}
			for _, source := range []string{".cloud_delete/legacy.txt", "visible/nested/.cloud_delete/nested-secret.txt", "bin-link/bin-secret.txt"} {
				rec := makeShareFileReq(t, fix, http.MethodGet, "/api/share/file/download?source="+source, nil)
				assert.Equal(t, http.StatusForbidden, rec.Code, "download source %q", source)
				assert.NotContains(t, rec.Body.String(), "secret")

				rec = makeShareFileReq(t, fix, http.MethodPost, "/api/share/file/properties", map[string]interface{}{"sources": []string{source}})
				assert.Equal(t, http.StatusForbidden, rec.Code, "properties source %q", source)
				assert.NotContains(t, rec.Body.String(), "secret")
			}
			for _, mediaPath := range []string{
				"/api/share/file/document/read/file/.cloud_delete/legacy.txt",
				"/api/share/file/document/read/file/visible/nested/.cloud_delete/nested-secret.txt",
				"/api/share/file/document/read/file/bin-link/bin-secret.txt",
			} {
				rec := shareMediaRequest(t, fix, mediaPath)
				assert.Equal(t, http.StatusForbidden, rec.Code, "media path %q", mediaPath)
				assert.NotContains(t, rec.Body.String(), "secret")
			}

			rec := makeShareFileReq(t, fix, http.MethodGet, "/api/share/file/list?showHidden=true", nil)
			require.Equal(t, http.StatusOK, rec.Code)
			items := fileListItemsByName(t, testutil.DecodeData(t, rec))
			assert.NotContains(t, items, ".cloud_delete")
			assert.NotContains(t, items, ".cloud_reserve")
		})
	}
}

func TestShareProperties_ShareScopedStatisticsAndNestedLocations(t *testing.T) {
	for _, sharePath := range []string{"/", "shared_subdir"} {
		t.Run("share root "+sharePath, func(t *testing.T) {
			fix := setupShareFileRouterForPath(t, "view", sharePath)
			base := ordinarySharedRoot(fix)
			stats := filepath.Join(base, "props-scope")
			writeTestFile(t, stats, "visible.txt", "abc")
			writeTestFile(t, stats, "nested/child.txt", "defg")
			writeTestFile(t, stats, ".cloud_reserve/internal.bin", strings.Repeat("r", 10000))
			writeTestFile(t, stats, ".cloud_delete/legacy.bin", strings.Repeat("d", 10000))

			rec := makeShareFileReq(t, fix, http.MethodPost, "/api/share/file/properties", map[string]interface{}{"sources": []string{"props-scope"}})
			require.Equal(t, http.StatusOK, rec.Code)
			data := testutil.DecodeData(t, rec)
			assert.Equal(t, "directory", data["type"])
			assert.Equal(t, float64(7), data["totalSizeBytes"])
			assert.Equal(t, "/", data["location"])
			contains := data["contains"].(map[string]interface{})
			assert.Equal(t, float64(2), contains["files"])
			assert.Equal(t, float64(1), contains["folders"])

			rec = makeShareFileReq(t, fix, http.MethodPost, "/api/share/file/properties", map[string]interface{}{"sources": []string{"props-scope/nested/child.txt"}})
			require.Equal(t, http.StatusOK, rec.Code)
			data = testutil.DecodeData(t, rec)
			assert.Equal(t, "file", data["type"])
			assert.Equal(t, float64(4), data["totalSizeBytes"])
			assert.Equal(t, "/props-scope/nested", data["location"])

			rec = makeShareFileReq(t, fix, http.MethodPost, "/api/share/file/properties", map[string]interface{}{"sources": []string{"props-scope/nested"}})
			require.Equal(t, http.StatusOK, rec.Code)
			data = testutil.DecodeData(t, rec)
			assert.Equal(t, "/props-scope", data["location"])
		})
	}
}

func TestRootShareProperties_DoNotCountRepositoryInternalStorage(t *testing.T) {
	fix := setupShareFileRouterForPath(t, "view", "/")
	before := makeShareFileReq(t, fix, http.MethodPost, "/api/share/file/properties", map[string]interface{}{"sources": []string{"/"}})
	require.Equal(t, http.StatusOK, before.Code)
	beforeData := testutil.DecodeData(t, before)

	writeTestFile(t, util.RecycleBinPath(fix.WorkDir), "deleted.bin", strings.Repeat("d", 20000))
	writeTestFile(t, filepath.Join(fix.WorkDir, ".cloud_reserve"), "internal.bin", strings.Repeat("r", 20000))
	writeTestFile(t, filepath.Join(fix.WorkDir, ".cloud_delete"), "legacy.bin", strings.Repeat("l", 20000))

	after := makeShareFileReq(t, fix, http.MethodPost, "/api/share/file/properties", map[string]interface{}{"sources": []string{"/"}})
	require.Equal(t, http.StatusOK, after.Code)
	afterData := testutil.DecodeData(t, after)
	assert.Equal(t, beforeData["totalSizeBytes"], afterData["totalSizeBytes"])
	assert.Equal(t, beforeData["contains"], afterData["contains"])
}

func TestBinRootedShareProperties_StayWithinAuthorizedBinRoot(t *testing.T) {
	fix := setupShareFileRouterForPath(t, "view", util.RecycleBinVirtualPath+"/authorized")
	binRoot := util.RecycleBinPath(fix.WorkDir)
	authorized := filepath.Join(binRoot, "authorized")
	require.NoError(t, os.RemoveAll(authorized))
	writeTestFile(t, authorized, "user.txt", "abc")
	writeTestFile(t, authorized, "nested/child.txt", "defg")
	writeTestFile(t, authorized, ".cloud_delete/legacy.bin", strings.Repeat("l", 10000))
	writeTestFile(t, binRoot, "sibling.bin", strings.Repeat("s", 10000))

	rec := makeShareFileReq(t, fix, http.MethodPost, "/api/share/file/properties", map[string]interface{}{"sources": []string{"/"}})
	require.Equal(t, http.StatusOK, rec.Code)
	data := testutil.DecodeData(t, rec)
	assert.Equal(t, "directory", data["type"])
	assert.Equal(t, float64(7), data["totalSizeBytes"])
	contains := data["contains"].(map[string]interface{})
	assert.Equal(t, float64(2), contains["files"])
	assert.Equal(t, float64(1), contains["folders"])
	assert.Equal(t, "/", data["location"])

	for _, source := range []string{"../sibling.bin", "/.cloud_delete/sibling.bin"} {
		rec = makeShareFileReq(t, fix, http.MethodPost, "/api/share/file/properties", map[string]interface{}{"sources": []string{source}})
		assert.Equal(t, http.StatusForbidden, rec.Code)
		assert.NotContains(t, rec.Body.String(), "10000")
	}
}

func TestRecycleBinSharePolicy_ModifyShare(t *testing.T) {
	fix := setupShareFileRouterForPath(t, "modify", util.RecycleBinVirtualPath)
	bin := util.RecycleBinPath(fix.WorkDir)

	list := makeShareFileReq(t, fix, http.MethodGet, "/api/share/file/list", nil)
	require.Equal(t, http.StatusOK, list.Code)
	listData := testutil.DecodeData(t, list)
	assert.Equal(t, true, listData["is_recycle_bin"])
	assert.Equal(t, util.RecycleBinVirtualPath, listData["share_root"])

	properties := makeShareFileReq(t, fix, http.MethodPost, "/api/share/file/properties", map[string]interface{}{"sources": []string{"/"}})
	require.Equal(t, http.StatusOK, properties.Code)

	denied := []struct {
		name   string
		method string
		path   string
		body   interface{}
	}{
		{"download", http.MethodGet, "/api/share/file/download?source=readme.txt", nil},
		{"media", http.MethodGet, "/api/share/file/document/read/file/readme.txt", nil},
		{"create", http.MethodPost, "/api/share/file/create-folder", map[string]string{"dir": "", "folderName": "created"}},
		{"rename", http.MethodPost, "/api/share/file/rename", map[string]string{"source": "readme.txt", "newName": "renamed.txt"}},
		{"copy", http.MethodPost, "/api/share/file/copy", map[string]interface{}{"sources": []string{"readme.txt"}, "destDir": "nested"}},
		{"move", http.MethodPost, "/api/share/file/move", map[string]interface{}{"sources": []string{"readme.txt"}, "destDir": "nested"}},
		{"soft delete", http.MethodPost, "/api/share/file/delete", map[string]interface{}{"sources": []string{"readme.txt"}}},
		{"permanent delete root", http.MethodPost, "/api/share/file/delete-permanent", map[string]interface{}{"sources": []string{"/"}}},
	}
	for _, tc := range denied {
		t.Run(tc.name, func(t *testing.T) {
			rec := makeShareFileReq(t, fix, tc.method, tc.path, tc.body)
			assert.Equal(t, http.StatusForbidden, rec.Code)
		})
	}
	upload := makeShareFileMultipartReq(t, fix, http.MethodPost, "/api/share/file/upload-chunk", "", []byte("data"))
	assert.Equal(t, http.StatusForbidden, upload.Code)
	assert.DirExists(t, bin)
	assert.FileExists(t, filepath.Join(bin, "readme.txt"))

	// A modify bin share may permanently delete a child entry.
	permanentDelete := makeShareFileReq(t, fix, http.MethodPost, "/api/share/file/delete-permanent", map[string]interface{}{"sources": []string{"readme.txt"}})
	require.Equal(t, http.StatusOK, permanentDelete.Code)
	require.Eventually(t, func() bool {
		_, err := os.Stat(filepath.Join(bin, "readme.txt"))
		return os.IsNotExist(err)
	}, 5*time.Second, 20*time.Millisecond)
	assert.DirExists(t, bin)
}

func TestRecycleBinSharePolicy_ViewShareCannotMutate(t *testing.T) {
	fix := setupShareFileRouterForPath(t, "view", util.RecycleBinVirtualPath)
	require.Equal(t, http.StatusOK, makeShareFileReq(t, fix, http.MethodGet, "/api/share/file/list", nil).Code)
	require.Equal(t, http.StatusOK, makeShareFileReq(t, fix, http.MethodPost, "/api/share/file/properties", map[string]interface{}{"sources": []string{"/"}}).Code)

	requests := []struct {
		path string
		body interface{}
	}{
		{"/api/share/file/delete-permanent", map[string]interface{}{"sources": []string{"readme.txt"}}},
		{"/api/share/file/delete", map[string]interface{}{"sources": []string{"readme.txt"}}},
		{"/api/share/file/create-folder", map[string]string{"dir": "", "folderName": "created"}},
		{"/api/share/file/rename", map[string]string{"source": "readme.txt", "newName": "renamed.txt"}},
		{"/api/share/file/copy", map[string]interface{}{"sources": []string{"readme.txt"}, "destDir": "nested"}},
		{"/api/share/file/move", map[string]interface{}{"sources": []string{"readme.txt"}, "destDir": "nested"}},
	}
	for _, tc := range requests {
		rec := makeShareFileReq(t, fix, http.MethodPost, tc.path, tc.body)
		assert.Equal(t, http.StatusForbidden, rec.Code, tc.path)
	}
	assert.Equal(t, http.StatusForbidden, makeShareFileMultipartReq(t, fix, http.MethodPost, "/api/share/file/upload-chunk", "", []byte("data")).Code)
	assert.FileExists(t, filepath.Join(util.RecycleBinPath(fix.WorkDir), "readme.txt"))
}

func TestRecycleBinSharePolicy_SingleFileBinShareCannotMutate(t *testing.T) {
	fix := setupSingleFileShareRouter(t, "modify")
	bin := util.RecycleBinPath(fix.WorkDir)
	singleBinFile := filepath.Join(bin, "single.txt")
	writeTestFile(t, bin, "single.txt", "single bin file")
	fix.Share.Path = util.RecycleBinVirtualPath + "/single.txt"
	_, err := config.DB.Exec(`UPDATE sharing_info SET path = ? WHERE id = ?`, fix.Share.Path, fix.Share.ID)
	require.NoError(t, err)
	token, err := middleware.GenerateShareJWT(fix.Auth.JWT, fix.Share.ID, fix.Share.Path, "modify", config.AppConfig.Auth.ShareJwtMaxAge)
	require.NoError(t, err)
	fix.ShareJWT = token

	list := makeShareFileReq(t, fix, http.MethodGet, "/api/share/file/list", nil)
	require.Equal(t, http.StatusOK, list.Code)
	data := testutil.DecodeData(t, list)
	assert.Equal(t, true, data["is_single_file"])
	assert.Equal(t, true, data["is_recycle_bin"])

	properties := makeShareFileReq(t, fix, http.MethodPost, "/api/share/file/properties", map[string]interface{}{"sources": []string{"/"}})
	require.Equal(t, http.StatusOK, properties.Code)

	for _, endpoint := range []string{"/api/share/file/delete-permanent", "/api/share/file/delete"} {
		rec := makeShareFileReq(t, fix, http.MethodPost, endpoint, map[string]interface{}{"sources": []string{"/"}})
		assert.Equal(t, http.StatusForbidden, rec.Code)
	}
	assert.Equal(t, http.StatusForbidden, makeShareFileReq(t, fix, http.MethodGet, "/api/share/file/download?source=/", nil).Code)
	assert.Equal(t, http.StatusForbidden, shareMediaRequest(t, fix, "/api/share/file/document/read/file/").Code)
	assert.Equal(t, "single bin file", mustReadFile(t, singleBinFile))
}

func TestOwnerRecycleBin_BrowseInfoAndPermanentDeleteRemainAvailable(t *testing.T) {
	router, cfg, db := setupFileRouter(t)
	testutil.CreateTestUser(t, db, "binowner", "pass123", "user")
	accessCookie := testutil.LoginAndGetCookie(t, router, "binowner", "pass123")
	bin := util.RecycleBinPath(cfg.Server.FileRoot)
	writeTestFile(t, bin, "gone.txt", "gone content")

	list := testutil.MakeAuthRequest(t, router, http.MethodGet, "/api/user/files/file-list?path=/.cloud_delete", nil, accessCookie)
	require.Equal(t, http.StatusOK, list.Code)
	items := fileListItemsByName(t, testutil.DecodeData(t, list))
	assert.Contains(t, items, "gone.txt")

	properties := testutil.MakeAuthRequestJSON(t, router, http.MethodPost, "/api/user/files/properties", map[string]interface{}{"sources": []string{"/.cloud_delete/gone.txt"}}, accessCookie)
	require.Equal(t, http.StatusOK, properties.Code)
	data := testutil.DecodeData(t, properties)
	assert.Equal(t, "file", data["type"])
	assert.Equal(t, float64(len("gone content")), data["totalSizeBytes"])

	deleted := testutil.MakeAuthRequestJSON(t, router, http.MethodPost, "/api/user/files/delete-permanent", map[string]interface{}{"sources": []string{"/.cloud_delete/gone.txt"}}, accessCookie)
	require.Equal(t, http.StatusOK, deleted.Code)
	require.Eventually(t, func() bool {
		_, err := os.Stat(filepath.Join(bin, "gone.txt"))
		return os.IsNotExist(err)
	}, 5*time.Second, 20*time.Millisecond)
}
