package controller_test

import (
	"net/http"
	"os"
	"path/filepath"
	"testing"

	"go-file-server/internal/config"
	"go-file-server/internal/testutil"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func findRepositoryRoot(t *testing.T) string {
	t.Helper()
	directory, err := os.Getwd()
	require.NoError(t, err)
	for {
		if _, err := os.Stat(filepath.Join(directory, "backend", "go.mod")); err == nil {
			return directory
		}
		parent := filepath.Dir(directory)
		require.NotEqual(t, parent, directory, "repository root not found")
		directory = parent
	}
}

func useRelativeDataWorkDir(t *testing.T) string {
	t.Helper()
	originalDirectory, err := os.Getwd()
	require.NoError(t, err)
	repoRoot := findRepositoryRoot(t)
	tempBase := filepath.Join(repoRoot, "temp")
	require.NoError(t, os.MkdirAll(tempBase, 0o755))
	relativeParent, err := os.MkdirTemp(tempBase, "relative-work-")
	require.NoError(t, err)
	require.NoError(t, os.Chdir(relativeParent))
	t.Cleanup(func() {
		assert.NoError(t, os.Chdir(originalDirectory))
		assert.NoError(t, os.RemoveAll(relativeParent))
	})

	require.NoError(t, os.MkdirAll("./data", 0o755))
	config.AppConfig.Server.FileRoot = "./data"
	return "./data"
}

func TestOwnerListAndProperties_RelativeWorkDir(t *testing.T) {
	router, _, db := setupFileRouter(t)
	testutil.CreateTestUser(t, db, "relativeowner", "pass123", "user")
	accessCookie := testutil.LoginAndGetCookie(t, router, "relativeowner", "pass123")
	waitForJobQueue(t)
	workDir := useRelativeDataWorkDir(t)
	writeTestFile(t, workDir, "nested/file.txt", "relative owner content")

	list := testutil.MakeAuthRequest(t, router, http.MethodGet, "/api/user/files/file-list?path=/", nil, accessCookie)
	require.Equal(t, http.StatusOK, list.Code)
	items := fileListItemsByName(t, testutil.DecodeData(t, list))
	requireDirectoryItemCount(t, items["nested"], 1)

	list = testutil.MakeAuthRequest(t, router, http.MethodGet, "/api/user/files/file-list?path=/nested", nil, accessCookie)
	require.Equal(t, http.StatusOK, list.Code)
	data := testutil.DecodeData(t, list)
	assert.Equal(t, "/nested", data["path"])
	items = fileListItemsByName(t, data)
	assert.Equal(t, "/nested/file.txt", items["file.txt"]["path"])

	properties := testutil.MakeAuthRequestJSON(t, router, http.MethodPost, "/api/user/files/properties", map[string]interface{}{"sources": []string{"/nested/file.txt"}}, accessCookie)
	require.Equal(t, http.StatusOK, properties.Code)
	data = testutil.DecodeData(t, properties)
	assert.Equal(t, "/nested", data["location"])
	assert.Equal(t, float64(len("relative owner content")), data["totalSizeBytes"])
}

func TestShareListPropertiesAndMedia_RelativeWorkDir(t *testing.T) {
	fix := setupShareFileRouterForPath(t, "view", "shared_subdir")
	waitForJobQueue(t)
	workDir := useRelativeDataWorkDir(t)
	fix.WorkDir = workDir
	writeTestFile(t, workDir, "shared_subdir/nested/file.txt", "relative share content")

	list := makeShareFileReq(t, fix, http.MethodGet, "/api/share/file/list", nil)
	require.Equal(t, http.StatusOK, list.Code)
	items := fileListItemsByName(t, testutil.DecodeData(t, list))
	requireDirectoryItemCount(t, items["nested"], 1)

	list = makeShareFileReq(t, fix, http.MethodGet, "/api/share/file/list?path=nested", nil)
	require.Equal(t, http.StatusOK, list.Code)
	data := testutil.DecodeData(t, list)
	assert.Equal(t, "/nested", data["path"])
	items = fileListItemsByName(t, data)
	fileItem := items["file.txt"]
	assert.Equal(t, "/nested/file.txt", fileItem["path"])

	properties := makeShareFileReq(t, fix, http.MethodPost, "/api/share/file/properties", map[string]interface{}{"sources": []string{"nested/file.txt"}})
	require.Equal(t, http.StatusOK, properties.Code)
	data = testutil.DecodeData(t, properties)
	assert.Equal(t, "/nested", data["location"])
	assert.Equal(t, float64(len("relative share content")), data["totalSizeBytes"])

	media := requestReturnedURL(t, fix.Router, fileItem["url"].(string), nil, fix.ShareJWT)
	require.Equal(t, http.StatusOK, media.Code)
	assert.Equal(t, "relative share content", media.Body.String())
}
