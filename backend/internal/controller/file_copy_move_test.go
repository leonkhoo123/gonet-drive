package controller_test

import (
	"encoding/json"
	"net/http"
	"os"
	"path/filepath"
	"testing"

	"go-file-server/internal/storage"
	"go-file-server/internal/testutil"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestCopyFiles_Success(t *testing.T) {
	router, cfg, db := setupFileRouter(t)
	testutil.CreateTestUser(t, db, "fileuser", "pass123", "user")
	accessCookie := testutil.LoginAndGetCookie(t, router, "fileuser", "pass123")

	writeTestFile(t, cfg.Server.FileRoot, "src/file.txt", "copy content")
	if err := os.MkdirAll(filepath.Join(cfg.Server.FileRoot, "dest"), 0755); err != nil {
		t.Fatalf("failed to create dest dir: %v", err)
	}

	rec := testutil.MakeAuthRequestJSON(t, router, http.MethodPost,
		"/api/user/files/copy",
		map[string]interface{}{
			"sources": []string{"/src/file.txt"},
			"destDir": "/dest",
		},
		accessCookie)

	assert.Equal(t, http.StatusOK, rec.Code)
	waitForJobQueue(t)

	_, err := os.Stat(filepath.Join(cfg.Server.FileRoot, "src/file.txt"))
	assert.NoError(t, err, "source file should still exist after copy")

	_, err = os.Stat(filepath.Join(cfg.Server.FileRoot, "dest/file.txt"))
	assert.NoError(t, err, "copied file should exist at destination")
}

func TestCopyFiles_SameDir(t *testing.T) {
	router, cfg, db := setupFileRouter(t)
	testutil.CreateTestUser(t, db, "fileuser", "pass123", "user")
	accessCookie := testutil.LoginAndGetCookie(t, router, "fileuser", "pass123")

	writeTestFile(t, cfg.Server.FileRoot, "same/file.txt", "copy content")

	rec := testutil.MakeAuthRequestJSON(t, router, http.MethodPost,
		"/api/user/files/copy",
		map[string]interface{}{
			"sources": []string{"/same/file.txt"},
			"destDir": "/same",
		},
		accessCookie)

	assert.Equal(t, http.StatusOK, rec.Code)
	waitForJobQueue(t)

	entries, err := os.ReadDir(filepath.Join(cfg.Server.FileRoot, "same"))
	require.NoError(t, err)
	assert.GreaterOrEqual(t, len(entries), 2, "should have original + copy")
}

func TestCopyFiles_PathTraversal(t *testing.T) {
	router, _, db := setupFileRouter(t)
	testutil.CreateTestUser(t, db, "fileuser", "pass123", "user")
	accessCookie := testutil.LoginAndGetCookie(t, router, "fileuser", "pass123")

	rec := testutil.MakeAuthRequestJSON(t, router, http.MethodPost,
		"/api/user/files/copy",
		map[string]interface{}{
			"sources": []string{"../"},
			"destDir": "/",
		},
		accessCookie)

	assert.Equal(t, http.StatusBadRequest, rec.Code)
}

func TestMoveFiles_Success(t *testing.T) {
	router, cfg, db := setupFileRouter(t)
	testutil.CreateTestUser(t, db, "fileuser", "pass123", "user")
	accessCookie := testutil.LoginAndGetCookie(t, router, "fileuser", "pass123")

	writeTestFile(t, cfg.Server.FileRoot, "src/file.txt", "move content")
	if err := os.MkdirAll(filepath.Join(cfg.Server.FileRoot, "dest"), 0755); err != nil {
		t.Fatalf("failed to create dest dir: %v", err)
	}

	rec := testutil.MakeAuthRequestJSON(t, router, http.MethodPost,
		"/api/user/files/move",
		map[string]interface{}{
			"sources": []string{"/src/file.txt"},
			"destDir": "/dest",
		},
		accessCookie)

	assert.Equal(t, http.StatusOK, rec.Code)
	waitForJobQueue(t)

	_, err := os.Stat(filepath.Join(cfg.Server.FileRoot, "src/file.txt"))
	assert.True(t, os.IsNotExist(err), "source file should be gone after move")

	_, err = os.Stat(filepath.Join(cfg.Server.FileRoot, "dest/file.txt"))
	assert.NoError(t, err, "moved file should exist at destination")
}

func TestMoveFiles_SameDir(t *testing.T) {
	router, cfg, db := setupFileRouter(t)
	testutil.CreateTestUser(t, db, "fileuser", "pass123", "user")
	accessCookie := testutil.LoginAndGetCookie(t, router, "fileuser", "pass123")

	writeTestFile(t, cfg.Server.FileRoot, "same/file.txt", "move content")

	rec := testutil.MakeAuthRequestJSON(t, router, http.MethodPost,
		"/api/user/files/move",
		map[string]interface{}{
			"sources": []string{"/same/file.txt"},
			"destDir": "/same",
		},
		accessCookie)

	assert.Equal(t, http.StatusBadRequest, rec.Code)
	var resp map[string]interface{}
	require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &resp))
	assert.Contains(t, resp["error"], "failed to start move operation")
}

func TestCopyFiles_ConflictPolicyReplace(t *testing.T) {
	router, cfg, db := setupFileRouter(t)
	testutil.CreateTestUser(t, db, "fileuser", "pass123", "user")
	accessCookie := testutil.LoginAndGetCookie(t, router, "fileuser", "pass123")

	writeTestFile(t, cfg.Server.FileRoot, "src/a.txt", "new content")
	writeTestFile(t, cfg.Server.FileRoot, "dest/a.txt", "old content")

	rec := testutil.MakeAuthRequestJSON(t, router, http.MethodPost,
		"/api/user/files/copy",
		map[string]interface{}{
			"sources":        []string{"/src/a.txt"},
			"destDir":        "/dest",
			"conflictPolicy": "replace",
		},
		accessCookie)

	assert.Equal(t, http.StatusOK, rec.Code)
	waitForJobQueue(t)

	content, err := os.ReadFile(filepath.Join(cfg.Server.FileRoot, "dest/a.txt"))
	require.NoError(t, err)
	assert.Equal(t, "new content", string(content))
}

func TestCopyFiles_ConflictDecisionSkip(t *testing.T) {
	router, cfg, db := setupFileRouter(t)
	testutil.CreateTestUser(t, db, "fileuser", "pass123", "user")
	accessCookie := testutil.LoginAndGetCookie(t, router, "fileuser", "pass123")

	writeTestFile(t, cfg.Server.FileRoot, "src/a.txt", "new content")
	writeTestFile(t, cfg.Server.FileRoot, "dest/a.txt", "old content")

	rec := testutil.MakeAuthRequestJSON(t, router, http.MethodPost,
		"/api/user/files/copy",
		map[string]interface{}{
			"sources":           []string{"/src/a.txt"},
			"destDir":           "/dest",
			"conflictDecisions": map[string]string{"/src/a.txt": "skip"},
		},
		accessCookie)

	assert.Equal(t, http.StatusOK, rec.Code)
	waitForJobQueue(t)

	content, err := os.ReadFile(filepath.Join(cfg.Server.FileRoot, "dest/a.txt"))
	require.NoError(t, err)
	assert.Equal(t, "old content", string(content))
	_, err = os.Stat(filepath.Join(cfg.Server.FileRoot, "dest/a (1).txt"))
	assert.True(t, os.IsNotExist(err))
}

func TestCopyFiles_ConflictPolicyKeepBoth(t *testing.T) {
	router, cfg, db := setupFileRouter(t)
	testutil.CreateTestUser(t, db, "fileuser", "pass123", "user")
	accessCookie := testutil.LoginAndGetCookie(t, router, "fileuser", "pass123")

	writeTestFile(t, cfg.Server.FileRoot, "src/a.txt", "new content")
	writeTestFile(t, cfg.Server.FileRoot, "dest/a.txt", "old content")

	rec := testutil.MakeAuthRequestJSON(t, router, http.MethodPost,
		"/api/user/files/copy",
		map[string]interface{}{
			"sources":        []string{"/src/a.txt"},
			"destDir":        "/dest",
			"conflictPolicy": "keepBoth",
		},
		accessCookie)

	assert.Equal(t, http.StatusOK, rec.Code)
	waitForJobQueue(t)

	content, err := os.ReadFile(filepath.Join(cfg.Server.FileRoot, "dest/a.txt"))
	require.NoError(t, err)
	assert.Equal(t, "old content", string(content))
	content, err = os.ReadFile(filepath.Join(cfg.Server.FileRoot, "dest/a (1).txt"))
	require.NoError(t, err)
	assert.Equal(t, "new content", string(content))
}

func TestCopyFiles_InvalidConflictAction(t *testing.T) {
	router, _, db := setupFileRouter(t)
	testutil.CreateTestUser(t, db, "fileuser", "pass123", "user")
	accessCookie := testutil.LoginAndGetCookie(t, router, "fileuser", "pass123")

	rec := testutil.MakeAuthRequestJSON(t, router, http.MethodPost,
		"/api/user/files/copy",
		map[string]interface{}{
			"sources":        []string{"/src/a.txt"},
			"destDir":        "/dest",
			"conflictPolicy": "bogus",
		},
		accessCookie)

	assert.Equal(t, http.StatusBadRequest, rec.Code)
}

func TestCopyFiles_InvalidConflictDecision(t *testing.T) {
	router, _, db := setupFileRouter(t)
	testutil.CreateTestUser(t, db, "fileuser", "pass123", "user")
	accessCookie := testutil.LoginAndGetCookie(t, router, "fileuser", "pass123")

	rec := testutil.MakeAuthRequestJSON(t, router, http.MethodPost,
		"/api/user/files/copy",
		map[string]interface{}{
			"sources":           []string{"/src/a.txt"},
			"destDir":           "/dest",
			"conflictDecisions": map[string]string{"/src/a.txt": "bogus"},
		},
		accessCookie)

	assert.Equal(t, http.StatusBadRequest, rec.Code)
}

func TestMoveFiles_InvalidConflictDecision(t *testing.T) {
	router, _, db := setupFileRouter(t)
	testutil.CreateTestUser(t, db, "fileuser", "pass123", "user")
	accessCookie := testutil.LoginAndGetCookie(t, router, "fileuser", "pass123")

	rec := testutil.MakeAuthRequestJSON(t, router, http.MethodPost,
		"/api/user/files/move",
		map[string]interface{}{
			"sources":           []string{"/src/a.txt"},
			"destDir":           "/dest",
			"conflictDecisions": map[string]string{"/src/a.txt": "bogus"},
		},
		accessCookie)

	assert.Equal(t, http.StatusBadRequest, rec.Code)
}

func TestMoveFiles_ConflictPolicyReplace(t *testing.T) {
	router, cfg, db := setupFileRouter(t)
	testutil.CreateTestUser(t, db, "fileuser", "pass123", "user")
	accessCookie := testutil.LoginAndGetCookie(t, router, "fileuser", "pass123")

	writeTestFile(t, cfg.Server.FileRoot, "src/a.txt", "new content")
	writeTestFile(t, cfg.Server.FileRoot, "dest/a.txt", "old content")

	rec := testutil.MakeAuthRequestJSON(t, router, http.MethodPost,
		"/api/user/files/move",
		map[string]interface{}{
			"sources":        []string{"/src/a.txt"},
			"destDir":        "/dest",
			"conflictPolicy": "replace",
		},
		accessCookie)

	assert.Equal(t, http.StatusOK, rec.Code)
	waitForJobQueue(t)

	content, err := os.ReadFile(filepath.Join(cfg.Server.FileRoot, "dest/a.txt"))
	require.NoError(t, err)
	assert.Equal(t, "new content", string(content))
	_, err = os.Stat(filepath.Join(cfg.Server.FileRoot, "src/a.txt"))
	assert.True(t, os.IsNotExist(err))
}

func TestMoveFiles_ConflictDecisionSkip(t *testing.T) {
	router, cfg, db := setupFileRouter(t)
	testutil.CreateTestUser(t, db, "fileuser", "pass123", "user")
	accessCookie := testutil.LoginAndGetCookie(t, router, "fileuser", "pass123")

	writeTestFile(t, cfg.Server.FileRoot, "src/a.txt", "new content")
	writeTestFile(t, cfg.Server.FileRoot, "dest/a.txt", "old content")

	rec := testutil.MakeAuthRequestJSON(t, router, http.MethodPost,
		"/api/user/files/move",
		map[string]interface{}{
			"sources":           []string{"/src/a.txt"},
			"destDir":           "/dest",
			"conflictDecisions": map[string]string{"/src/a.txt": "skip"},
		},
		accessCookie)

	assert.Equal(t, http.StatusOK, rec.Code)
	waitForJobQueue(t)

	destContent, err := os.ReadFile(filepath.Join(cfg.Server.FileRoot, "dest/a.txt"))
	require.NoError(t, err)
	assert.Equal(t, "old content", string(destContent))
	srcContent, err := os.ReadFile(filepath.Join(cfg.Server.FileRoot, "src/a.txt"))
	require.NoError(t, err)
	assert.Equal(t, "new content", string(srcContent))
}

func TestCopyFiles_ConflictStorageAccounting(t *testing.T) {
	router, cfg, db := setupFileRouter(t)
	testutil.CreateTestUser(t, db, "fileuser", "pass123", "user")
	accessCookie := testutil.LoginAndGetCookie(t, router, "fileuser", "pass123")

	startUsage := storage.GetUsage()
	storage.AddUsage(1_000_000)
	defer func() {
		endUsage := storage.GetUsage()
		if endUsage > startUsage {
			storage.SubtractUsage(endUsage - startUsage)
		} else if endUsage < startUsage {
			storage.AddUsage(startUsage - endUsage)
		}
	}()

	writeTestFile(t, cfg.Server.FileRoot, "src/a.txt", "new1234567")
	writeTestFile(t, cfg.Server.FileRoot, "dest/a.txt", "old01234567890123456789012345678901234567890123456789012345678901234567890123456789012345678901234567890")

	before := storage.GetUsage()
	rec := testutil.MakeAuthRequestJSON(t, router, http.MethodPost,
		"/api/user/files/copy",
		map[string]interface{}{
			"sources":        []string{"/src/a.txt"},
			"destDir":        "/dest",
			"conflictPolicy": "replace",
		},
		accessCookie)
	require.Equal(t, http.StatusOK, rec.Code)
	waitForJobQueue(t)
	afterReplace := storage.GetUsage()
	assert.Equal(t, before-int64(len("old01234567890123456789012345678901234567890123456789012345678901234567890123456789012345678901234567890")-len("new1234567")), afterReplace)

	writeTestFile(t, cfg.Server.FileRoot, "src/b.txt", "skipnew")
	writeTestFile(t, cfg.Server.FileRoot, "dest/b.txt", "oldkeepme")
	rec = testutil.MakeAuthRequestJSON(t, router, http.MethodPost,
		"/api/user/files/copy",
		map[string]interface{}{
			"sources":           []string{"/src/b.txt"},
			"destDir":           "/dest",
			"conflictDecisions": map[string]string{"/src/b.txt": "skip"},
		},
		accessCookie)
	require.Equal(t, http.StatusOK, rec.Code)
	waitForJobQueue(t)
	assert.Equal(t, afterReplace, storage.GetUsage())

	writeTestFile(t, cfg.Server.FileRoot, "src/c.txt", "moved")
	writeTestFile(t, cfg.Server.FileRoot, "dest/c.txt", "oldmovecontent")
	rec = testutil.MakeAuthRequestJSON(t, router, http.MethodPost,
		"/api/user/files/move",
		map[string]interface{}{
			"sources":        []string{"/src/c.txt"},
			"destDir":        "/dest",
			"conflictPolicy": "replace",
		},
		accessCookie)
	require.Equal(t, http.StatusOK, rec.Code)
	waitForJobQueue(t)
	assert.Equal(t, afterReplace-int64(len("oldmovecontent")), storage.GetUsage())
}
