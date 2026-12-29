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

func TestDeleteSoft_Success(t *testing.T) {
	router, cfg, db := setupFileRouter(t)
	testutil.CreateTestUser(t, db, "fileuser", "pass123", "user")
	accessCookie := testutil.LoginAndGetCookie(t, router, "fileuser", "pass123")

	writeTestFile(t, cfg.Server.FileRoot, "todel.txt", "delete me")

	rec := testutil.MakeAuthRequestJSON(t, router, http.MethodPost,
		"/api/user/files/delete",
		map[string]interface{}{
			"sources": []string{"/todel.txt"},
		},
		accessCookie)

	assert.Equal(t, http.StatusOK, rec.Code)
	waitForJobQueue(t)

	_, err := os.Stat(filepath.Join(cfg.Server.FileRoot, "todel.txt"))
	assert.True(t, os.IsNotExist(err), "file should be gone from original location")

	_, err = os.Stat(filepath.Join(cfg.Server.FileRoot, ".cloud_reserve", ".cloud_delete", "todel.txt"))
	assert.NoError(t, err, "file should be in .cloud_reserve/.cloud_delete")
}

func TestDeleteSoft_CreatesRecycleBinWhenOnlyReserveExists(t *testing.T) {
	router, cfg, db := setupFileRouter(t)
	testutil.CreateTestUser(t, db, "fileuser", "pass123", "user")
	accessCookie := testutil.LoginAndGetCookie(t, router, "fileuser", "pass123")

	root := cfg.Server.FileRoot
	reserve := filepath.Join(root, ".cloud_reserve")
	bin := filepath.Join(reserve, ".cloud_delete")
	require.NoError(t, os.RemoveAll(bin))
	require.NoError(t, os.MkdirAll(reserve, 0755))
	require.NoDirExists(t, bin)
	writeTestFile(t, root, "soft.txt", "soft delete content")

	rec := testutil.MakeAuthRequestJSON(t, router, http.MethodPost,
		"/api/user/files/delete",
		map[string]interface{}{
			"sources": []string{"/soft.txt"},
		},
		accessCookie)

	require.Equal(t, http.StatusOK, rec.Code)
	waitForJobQueue(t)

	assert.NoFileExists(t, filepath.Join(root, "soft.txt"))
	content, err := os.ReadFile(filepath.Join(bin, "soft.txt"))
	require.NoError(t, err)
	assert.Equal(t, "soft delete content", string(content))
}

func TestRecycleBin_VirtualPathMapping(t *testing.T) {
	router, cfg, db := setupFileRouter(t)
	testutil.CreateTestUser(t, db, "fileuser", "pass123", "user")
	accessCookie := testutil.LoginAndGetCookie(t, router, "fileuser", "pass123")

	writeTestFile(t, cfg.Server.FileRoot, "recycleme.txt", "recycle content")

	// Soft delete moves the file into the physical reserve-nested recycle bin.
	rec := testutil.MakeAuthRequestJSON(t, router, http.MethodPost,
		"/api/user/files/delete",
		map[string]interface{}{
			"sources": []string{"/recycleme.txt"},
		},
		accessCookie)
	require.Equal(t, http.StatusOK, rec.Code)
	waitForJobQueue(t)

	// The recycle bin is still addressed through the virtual "/.cloud_delete" path.
	rec = testutil.MakeAuthRequest(t, router, http.MethodGet,
		"/api/user/files/file-list?path=/.cloud_delete", nil, accessCookie)
	require.Equal(t, http.StatusOK, rec.Code)

	var envelope map[string]interface{}
	require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &envelope))
	resp := envelope["data"].(map[string]interface{})
	assert.Equal(t, "/.cloud_delete", resp["path"])

	items := resp["items"].([]interface{})
	require.Len(t, items, 1)
	item := items[0].(map[string]interface{})
	assert.Equal(t, "recycleme.txt", item["name"])
	assert.Equal(t, "/.cloud_delete/recycleme.txt", item["path"])

	// Permanent delete from the recycle bin uses the virtual path too.
	rec = testutil.MakeAuthRequestJSON(t, router, http.MethodPost,
		"/api/user/files/delete-permanent",
		map[string]interface{}{
			"sources": []string{"/.cloud_delete/recycleme.txt"},
		},
		accessCookie)
	require.Equal(t, http.StatusOK, rec.Code)
	waitForJobQueue(t)

	_, err := os.Stat(filepath.Join(cfg.Server.FileRoot, ".cloud_reserve", ".cloud_delete", "recycleme.txt"))
	assert.True(t, os.IsNotExist(err), "file should be permanently removed from the recycle bin")
}

func TestDeleteSoft_RejectsRepositoryRoot(t *testing.T) {
	router, cfg, db := setupFileRouter(t)
	testutil.CreateTestUser(t, db, "fileuser", "pass123", "user")
	accessCookie := testutil.LoginAndGetCookie(t, router, "fileuser", "pass123")

	root := cfg.Server.FileRoot
	writeTestFile(t, root, "keep.txt", "keep me")

	rec := testutil.MakeAuthRequestJSON(t, router, http.MethodPost,
		"/api/user/files/delete",
		map[string]interface{}{
			"sources": []string{"/"},
		},
		accessCookie)

	assert.Equal(t, http.StatusBadRequest, rec.Code)
	var resp map[string]interface{}
	require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &resp))
	assert.Contains(t, resp["error"], "failed to start delete operation")
	waitForJobQueue(t)
	assert.DirExists(t, root)
	assert.Equal(t, "keep me", mustReadFile(t, filepath.Join(root, "keep.txt")))
}

func TestDeleteSoft_ProtectedDir(t *testing.T) {
	router, cfg, db := setupFileRouter(t)
	testutil.CreateTestUser(t, db, "fileuser", "pass123", "user")
	accessCookie := testutil.LoginAndGetCookie(t, router, "fileuser", "pass123")

	reservePath := filepath.Join(cfg.Server.FileRoot, ".cloud_reserve")
	if err := os.MkdirAll(reservePath, 0755); err != nil {
		t.Fatalf("failed to create .cloud_reserve: %v", err)
	}

	rec := testutil.MakeAuthRequestJSON(t, router, http.MethodPost,
		"/api/user/files/delete",
		map[string]interface{}{
			"sources": []string{"/.cloud_reserve"},
		},
		accessCookie)

	assert.Equal(t, http.StatusBadRequest, rec.Code)
	var resp map[string]interface{}
	require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &resp))
	assert.Contains(t, resp["error"], "failed to start delete operation")
}

func TestDeletePermanent_Success(t *testing.T) {
	router, cfg, db := setupFileRouter(t)
	testutil.CreateTestUser(t, db, "fileuser", "pass123", "user")
	accessCookie := testutil.LoginAndGetCookie(t, router, "fileuser", "pass123")

	writeTestFile(t, cfg.Server.FileRoot, "permdel.txt", "delete me permanently")

	rec := testutil.MakeAuthRequestJSON(t, router, http.MethodPost,
		"/api/user/files/delete-permanent",
		map[string]interface{}{
			"sources": []string{"/permdel.txt"},
		},
		accessCookie)

	assert.Equal(t, http.StatusOK, rec.Code)
	waitForJobQueue(t)

	_, err := os.Stat(filepath.Join(cfg.Server.FileRoot, "permdel.txt"))
	assert.True(t, os.IsNotExist(err), "file should be permanently gone")
}

func TestDeletePermanent_RejectsRepositoryRoot(t *testing.T) {
	router, cfg, db := setupFileRouter(t)
	testutil.CreateTestUser(t, db, "fileuser", "pass123", "user")
	accessCookie := testutil.LoginAndGetCookie(t, router, "fileuser", "pass123")

	root := cfg.Server.FileRoot
	writeTestFile(t, root, "keep.txt", "keep me")

	rec := testutil.MakeAuthRequestJSON(t, router, http.MethodPost,
		"/api/user/files/delete-permanent",
		map[string]interface{}{
			"sources": []string{"/"},
		},
		accessCookie)

	assert.Equal(t, http.StatusBadRequest, rec.Code)
	waitForJobQueue(t)
	assert.DirExists(t, root)
	assert.Equal(t, "keep me", mustReadFile(t, filepath.Join(root, "keep.txt")))
}

func TestDeletePermanent_ProtectedDir(t *testing.T) {
	router, cfg, db := setupFileRouter(t)
	testutil.CreateTestUser(t, db, "fileuser", "pass123", "user")
	accessCookie := testutil.LoginAndGetCookie(t, router, "fileuser", "pass123")

	reservePath := filepath.Join(cfg.Server.FileRoot, ".cloud_reserve")
	if err := os.MkdirAll(reservePath, 0755); err != nil {
		t.Fatalf("failed to create .cloud_reserve: %v", err)
	}

	rec := testutil.MakeAuthRequestJSON(t, router, http.MethodPost,
		"/api/user/files/delete-permanent",
		map[string]interface{}{
			"sources": []string{"/.cloud_reserve", "/.cloud_delete"},
		},
		accessCookie)

	assert.Equal(t, http.StatusBadRequest, rec.Code)
	var resp map[string]interface{}
	require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &resp))
	assert.Contains(t, resp["error"], "failed to start permanent delete operation")
}
