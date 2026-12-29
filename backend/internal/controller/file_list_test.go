package controller_test

import (
	"encoding/json"
	"net/http"
	"os"
	"path/filepath"
	"testing"

	"go-file-server/internal/testutil"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestFileList_EmptyDir(t *testing.T) {
	router, _, db := setupFileRouter(t)
	testutil.CreateTestUser(t, db, "fileuser", "pass123", "user")
	accessCookie := testutil.LoginAndGetCookie(t, router, "fileuser", "pass123")

	rec := testutil.MakeAuthRequest(t, router, http.MethodGet,
		"/api/user/files/file-list?path=/", nil, accessCookie)

	assert.Equal(t, http.StatusOK, rec.Code)
	var envelope map[string]interface{}
	require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &envelope))
	resp := envelope["data"].(map[string]interface{})
	assert.Equal(t, "/", resp["path"])
	assert.Equal(t, float64(0), resp["count"])
	assert.Equal(t, float64(0), resp["file_count"])
	assert.Equal(t, float64(0), resp["folder_count"])
	items := resp["items"]
	assert.Empty(t, items, "items should be empty")
}

func TestFileList_WithFiles(t *testing.T) {
	router, cfg, db := setupFileRouter(t)
	testutil.CreateTestUser(t, db, "fileuser", "pass123", "user")
	accessCookie := testutil.LoginAndGetCookie(t, router, "fileuser", "pass123")

	writeTestFile(t, cfg.Server.FileRoot, "alpha.txt", "hello")
	writeTestFile(t, cfg.Server.FileRoot, "beta.txt", "world")
	if err := os.MkdirAll(filepath.Join(cfg.Server.FileRoot, "subdir"), 0755); err != nil {
		t.Fatalf("failed to create subdir: %v", err)
	}

	rec := testutil.MakeAuthRequest(t, router, http.MethodGet,
		"/api/user/files/file-list?path=/", nil, accessCookie)

	assert.Equal(t, http.StatusOK, rec.Code)
	var envelope map[string]interface{}
	require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &envelope))
	resp := envelope["data"].(map[string]interface{})

	items := resp["items"].([]interface{})
	assert.Len(t, items, 3)
	assert.Equal(t, float64(2), resp["file_count"])
	assert.Equal(t, float64(1), resp["folder_count"])
	assert.Equal(t, float64(3), resp["count"])

	names := make(map[string]bool)
	for _, item := range items {
		m := item.(map[string]interface{})
		names[m["name"].(string)] = true
	}
	assert.True(t, names["alpha.txt"])
	assert.True(t, names["beta.txt"])
	assert.True(t, names["subdir"])
}

func TestFileList_PathTraversal(t *testing.T) {
	router, _, db := setupFileRouter(t)
	testutil.CreateTestUser(t, db, "fileuser", "pass123", "user")
	accessCookie := testutil.LoginAndGetCookie(t, router, "fileuser", "pass123")

	rec := testutil.MakeAuthRequest(t, router, http.MethodGet,
		"/api/user/files/file-list?path=../", nil, accessCookie)

	assert.Equal(t, http.StatusForbidden, rec.Code)
}

func TestFileList_Unauthenticated(t *testing.T) {
	router, _, _ := setupFileRouter(t)

	rec := testutil.MakeAuthRequest(t, router, http.MethodGet,
		"/api/user/files/file-list?path=/", nil, nil)

	assert.Equal(t, http.StatusUnauthorized, rec.Code)
	testutil.AssertAuthError(t, rec, http.StatusUnauthorized)
}

func TestFileList_DirectoryItemCounts(t *testing.T) {
	router, cfg, db := setupFileRouter(t)
	testutil.CreateTestUser(t, db, "countuser", "pass123", "user")
	accessCookie := testutil.LoginAndGetCookie(t, router, "countuser", "pass123")

	root := cfg.Server.FileRoot
	require.NoError(t, os.MkdirAll(filepath.Join(root, "empty"), 0o755))
	writeTestFile(t, root, "single/only.txt", "one")
	writeTestFile(t, root, "multiple/file.txt", "two")
	writeTestFile(t, root, "multiple/nested/deep.txt", "not recursively counted")
	writeTestFile(t, root, "hidden/visible.txt", "visible")
	writeTestFile(t, root, "hidden/.hidden-file", "hidden")
	writeTestFile(t, root, "hidden/.hidden-directory/nested.txt", "hidden directory")
	writeTestFile(t, root, "plain.txt", "file")
	writeTestFile(t, root, ".cloud_reserve/internal.txt", "system")
	writeTestFile(t, root, ".cloud_delete/legacy.txt", "system")

	rec := testutil.MakeAuthRequest(t, router, http.MethodGet,
		"/api/user/files/file-list?path=/", nil, accessCookie)
	require.Equal(t, http.StatusOK, rec.Code)

	data := testutil.DecodeData(t, rec)
	items := fileListItemsByName(t, data)
	require.Len(t, items, 5)
	requireDirectoryItemCount(t, items["empty"], 0)
	requireDirectoryItemCount(t, items["single"], 1)
	requireDirectoryItemCount(t, items["multiple"], 2)
	requireDirectoryItemCount(t, items["hidden"], 1)
	assert.NotContains(t, items["plain.txt"], "item_count")
	assert.Equal(t, false, items["plain.txt"]["isShared"])
	assert.NotContains(t, items, ".cloud_reserve")
	assert.NotContains(t, items, ".cloud_delete")
	assert.Equal(t, float64(1), data["file_count"])
	assert.Equal(t, float64(4), data["folder_count"])

	rec = testutil.MakeAuthRequest(t, router, http.MethodGet,
		"/api/user/files/file-list?path=/&showHidden=true", nil, accessCookie)
	require.Equal(t, http.StatusOK, rec.Code)

	items = fileListItemsByName(t, testutil.DecodeData(t, rec))
	requireDirectoryItemCount(t, items["hidden"], 3)
	assert.NotContains(t, items, ".cloud_reserve")
	assert.NotContains(t, items, ".cloud_delete")
}

func TestFileList_UnreadableDirectoryCountIsOmitted(t *testing.T) {
	router, cfg, db := setupFileRouter(t)
	testutil.CreateTestUser(t, db, "unreadableuser", "pass123", "user")
	accessCookie := testutil.LoginAndGetCookie(t, router, "unreadableuser", "pass123")

	unreadable := filepath.Join(cfg.Server.FileRoot, "unreadable")
	createUnreadableTestDirectory(t, unreadable)
	writeTestFile(t, cfg.Server.FileRoot, "readable/file.txt", "readable")
	writeTestFile(t, cfg.Server.FileRoot, "plain.txt", "file")

	rec := testutil.MakeAuthRequest(t, router, http.MethodGet,
		"/api/user/files/file-list?path=/", nil, accessCookie)
	require.Equal(t, http.StatusOK, rec.Code)

	items := fileListItemsByName(t, testutil.DecodeData(t, rec))
	require.Contains(t, items, "unreadable")
	assert.NotContains(t, items["unreadable"], "item_count")
	requireDirectoryItemCount(t, items["readable"], 1)
	assert.NotContains(t, items["plain.txt"], "item_count")
}

func TestFileList_RecycleBinVirtualPathCounts(t *testing.T) {
	router, cfg, db := setupFileRouter(t)
	testutil.CreateTestUser(t, db, "recyclecountuser", "pass123", "user")
	accessCookie := testutil.LoginAndGetCookie(t, router, "recyclecountuser", "pass123")

	bin := filepath.Join(cfg.Server.FileRoot, ".cloud_reserve", ".cloud_delete")
	writeTestFile(t, bin, "restored/visible.txt", "visible")
	writeTestFile(t, bin, "restored/.hidden-file", "hidden")
	writeTestFile(t, bin, "restored/nested/deep.txt", "not recursively counted")
	writeTestFile(t, bin, "restored/.hidden-directory/child.txt", "hidden directory")
	writeTestFile(t, bin, ".hidden-bin-file", "hidden")
	writeTestFile(t, bin, ".hidden-bin-directory/child.txt", "hidden directory")
	writeTestFile(t, bin, ".cloud_reserve/internal.txt", "system")
	writeTestFile(t, bin, ".cloud_delete/legacy.txt", "system")

	rec := testutil.MakeAuthRequest(t, router, http.MethodGet,
		"/api/user/files/file-list?path=/.cloud_delete", nil, accessCookie)
	require.Equal(t, http.StatusOK, rec.Code)

	data := testutil.DecodeData(t, rec)
	assert.Equal(t, "/.cloud_delete", data["path"])
	items := fileListItemsByName(t, data)
	requireDirectoryItemCount(t, items["restored"], 2)
	assert.NotContains(t, items, ".hidden-bin-file")
	assert.NotContains(t, items, ".hidden-bin-directory")

	rec = testutil.MakeAuthRequest(t, router, http.MethodGet,
		"/api/user/files/file-list?path=/.cloud_delete&showHidden=true", nil, accessCookie)
	require.Equal(t, http.StatusOK, rec.Code)

	data = testutil.DecodeData(t, rec)
	assert.Equal(t, "/.cloud_delete", data["path"])
	items = fileListItemsByName(t, data)
	requireDirectoryItemCount(t, items["restored"], 4)
	requireDirectoryItemCount(t, items[".hidden-bin-directory"], 1)
	assert.NotContains(t, items[".hidden-bin-file"], "item_count")
	assert.NotContains(t, items, ".cloud_reserve")
	assert.NotContains(t, items, ".cloud_delete")
}

func TestFileList_RecycleBinRequiresVirtualPath(t *testing.T) {
	router, cfg, db := setupFileRouter(t)
	testutil.CreateTestUser(t, db, "recyclealiasuser", "pass123", "user")
	accessCookie := testutil.LoginAndGetCookie(t, router, "recyclealiasuser", "pass123")

	bin := filepath.Join(cfg.Server.FileRoot, ".cloud_reserve", ".cloud_delete")
	writeTestFile(t, bin, "recycle-secret.txt", "recycle content")
	require.NoError(t, os.Symlink(bin, filepath.Join(cfg.Server.FileRoot, "recycle-link")))

	rec := testutil.MakeAuthRequest(t, router, http.MethodGet,
		"/api/user/files/file-list?path=/recycle-link", nil, accessCookie)
	assert.Equal(t, http.StatusForbidden, rec.Code)
	assert.NotContains(t, rec.Body.String(), "recycle-secret")

	rec = testutil.MakeAuthRequest(t, router, http.MethodGet,
		"/api/user/files/file-list?path=/.cloud_delete", nil, accessCookie)
	require.Equal(t, http.StatusOK, rec.Code)
	items := fileListItemsByName(t, testutil.DecodeData(t, rec))
	require.Contains(t, items, "recycle-secret.txt")
}

func TestFileList_RecycleBinRejectsSymlinkEscape(t *testing.T) {
	router, cfg, db := setupFileRouter(t)
	testutil.CreateTestUser(t, db, "recycleescapeuser", "pass123", "user")
	accessCookie := testutil.LoginAndGetCookie(t, router, "recycleescapeuser", "pass123")

	bin := filepath.Join(cfg.Server.FileRoot, ".cloud_reserve", ".cloud_delete")
	other := filepath.Join(cfg.Server.FileRoot, "other")
	writeTestFile(t, other, "secret.txt", "outside bin")
	require.NoError(t, os.MkdirAll(bin, 0o755))
	require.NoError(t, os.Symlink(other, filepath.Join(bin, "link")))

	rec := testutil.MakeAuthRequest(t, router, http.MethodGet,
		"/api/user/files/file-list?path=/.cloud_delete/link", nil, accessCookie)
	assert.Equal(t, http.StatusForbidden, rec.Code)
	assert.NotContains(t, rec.Body.String(), "outside bin")
}

func fileListItemsByName(t *testing.T, data map[string]interface{}) map[string]map[string]interface{} {
	t.Helper()
	rawItems, ok := data["items"].([]interface{})
	require.True(t, ok, "file list should contain an items array")

	items := make(map[string]map[string]interface{}, len(rawItems))
	for _, rawItem := range rawItems {
		item, ok := rawItem.(map[string]interface{})
		require.True(t, ok, "file list item should be an object")
		name, ok := item["name"].(string)
		require.True(t, ok, "file list item should contain a name")
		items[name] = item
	}
	return items
}

func requireDirectoryItemCount(t *testing.T, item map[string]interface{}, want int) {
	t.Helper()
	require.NotNil(t, item, "directory should be present in the file list")
	require.Equal(t, "dir", item["type"])
	count, ok := item["item_count"].(float64)
	require.True(t, ok, "readable directory should contain item_count")
	assert.Equal(t, float64(want), count)
}

func createUnreadableTestDirectory(t *testing.T, path string) {
	t.Helper()
	require.NoError(t, os.MkdirAll(path, 0o755))
	require.NoError(t, os.WriteFile(filepath.Join(path, "hidden.txt"), []byte("unreadable"), 0o644))
	require.NoError(t, os.Chmod(path, 0o000))
	t.Cleanup(func() {
		assert.NoError(t, os.Chmod(path, 0o700))
	})
	if _, err := os.ReadDir(path); err == nil {
		t.Skip("current user can read mode 0000 directories")
	}
}
