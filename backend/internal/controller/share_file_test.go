package controller_test

import (
	"bytes"
	"encoding/json"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"go-file-server/internal/config"
	"go-file-server/internal/controller"
	"go-file-server/internal/middleware"
	"go-file-server/internal/model"
	"go-file-server/internal/repository"
	"go-file-server/internal/service"
	"go-file-server/internal/testutil"
	"go-file-server/internal/util"
	"go-file-server/internal/ws"

	"github.com/gin-gonic/gin"
	"github.com/leonkhoo123/gonet-auth/auth"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

var startWorkerOnce sync.Once
var startWSOnce sync.Once

type shareFileFixture struct {
	Router         *gin.Engine
	WorkDir        string
	Share          *model.SharingInfo
	ShareJWT       string
	Auth           *auth.Auth
	SharingService *service.SharingService
}

func setupShareFileRouter(t *testing.T, authority string) *shareFileFixture {
	t.Helper()
	return setupShareFileRouterForPath(t, authority, "shared_subdir")
}

func setupShareFileRouterForPath(t *testing.T, authority, sharePath string) *shareFileFixture {
	t.Helper()
	db := testutil.SetupTestDB(t)
	cfg := config.AppConfig
	workDir := cfg.Server.FileRoot

	startWorkerOnce.Do(service.StartFileOperationWorker)
	startWSOnce.Do(func() { go ws.Manager.Start() })

	router := gin.New()

	shareRepo := repository.NewSQLiteSharingRepo(db)
	_, sharingService, _, authInstance, _ := testutil.SetupServices(t, db, workDir)

	// Create test directory structure inside workdir
	sharedDir := filepath.Join(workDir, sharePath)
	if sharePath == util.RecycleBinVirtualPath {
		sharedDir = util.RecycleBinPath(workDir)
	} else if strings.HasPrefix(sharePath, util.RecycleBinVirtualPath+"/") {
		binRelative := strings.TrimPrefix(sharePath, util.RecycleBinVirtualPath+"/")
		sharedDir = filepath.Join(util.RecycleBinPath(workDir), filepath.FromSlash(binRelative))
	}
	require.NoError(t, os.MkdirAll(sharedDir, 0o755))
	require.NoError(t, os.WriteFile(filepath.Join(sharedDir, "readme.txt"), []byte("hello share world\n"), 0o644))

	nestedDir := filepath.Join(sharedDir, "nested")
	require.NoError(t, os.MkdirAll(nestedDir, 0o755))
	require.NoError(t, os.WriteFile(filepath.Join(nestedDir, "data.bin"), []byte("binary data"), 0o644))

	// Create directory outside the shared path for traversal tests
	outsideDir := filepath.Join(workDir, "outside")
	require.NoError(t, os.MkdirAll(outsideDir, 0o755))
	require.NoError(t, os.WriteFile(filepath.Join(outsideDir, "secret.txt"), []byte("secret"), 0o644))

	// Create share in DB
	shareID := "share-file-test-" + authority
	share := &model.SharingInfo{
		ID:          shareID,
		Path:        sharePath,
		PinHash:     "$2a$10$aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
		ExpiresAt:   time.Now().Add(24 * time.Hour),
		Blocked:     false,
		Authority:   authority,
		Username:    "fileowner",
		Description: "share file test",
		CreatedAt:   time.Now(),
	}
	require.NoError(t, shareRepo.Create(share))

	// Generate share JWT signed with the library-managed secret.
	tokenStr, err := middleware.GenerateShareJWT(authInstance.JWT, share.ID, share.Path, share.Authority, cfg.Auth.ShareJwtMaxAge)
	require.NoError(t, err)

	controller.SetupShareFileRoutes(router, shareRepo, authInstance)
	controller.SetupPublicShareRoutes(router, sharingService)

	return &shareFileFixture{
		Router:         router,
		WorkDir:        workDir,
		Share:          share,
		ShareJWT:       tokenStr,
		Auth:           authInstance,
		SharingService: sharingService,
	}
}

// setupSingleFileShareRouter builds a router whose share points at a single
// regular file rather than a directory. The JWT is generated with the requested
// authority so we can verify that the runtime guard blocks modification even
// when a "modify" token is presented (e.g. links issued before the restriction).
func setupSingleFileShareRouter(t *testing.T, authority string) *shareFileFixture {
	t.Helper()
	db := testutil.SetupTestDB(t)
	cfg := config.AppConfig
	workDir := cfg.Server.FileRoot

	startWorkerOnce.Do(service.StartFileOperationWorker)
	startWSOnce.Do(func() { go ws.Manager.Start() })

	router := gin.New()

	shareRepo := repository.NewSQLiteSharingRepo(db)
	_, sharingService, _, authInstance, _ := testutil.SetupServices(t, db, workDir)

	require.NoError(t, os.WriteFile(filepath.Join(workDir, "single.txt"), []byte("single file share\n"), 0o644))

	shareID := "share-single-file-" + authority
	share := &model.SharingInfo{
		ID:          shareID,
		Path:        "single.txt",
		PinHash:     "$2a$10$aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
		ExpiresAt:   time.Now().Add(24 * time.Hour),
		Blocked:     false,
		Authority:   authority,
		Username:    "fileowner",
		Description: "single file share test",
		CreatedAt:   time.Now(),
	}
	require.NoError(t, shareRepo.Create(share))

	tokenStr, err := middleware.GenerateShareJWT(authInstance.JWT, share.ID, share.Path, share.Authority, cfg.Auth.ShareJwtMaxAge)
	require.NoError(t, err)

	controller.SetupShareFileRoutes(router, shareRepo, authInstance)
	controller.SetupPublicShareRoutes(router, sharingService)

	return &shareFileFixture{
		Router:         router,
		WorkDir:        workDir,
		Share:          share,
		ShareJWT:       tokenStr,
		Auth:           authInstance,
		SharingService: sharingService,
	}
}

// makeShareFileReq makes a JSON request with share JWT cookie and share_id query param.
func makeShareFileReq(t *testing.T, fix *shareFileFixture, method, urlPath string, body interface{}) *httptest.ResponseRecorder {
	t.Helper()

	var bodyReader *bytes.Buffer
	if body != nil {
		jsonBytes, err := json.Marshal(body)
		require.NoError(t, err)
		bodyReader = bytes.NewBuffer(jsonBytes)
	} else {
		bodyReader = bytes.NewBuffer(nil)
	}

	req := httptest.NewRequest(method, urlPath, bodyReader)
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	cookieName := "shareJwt_" + fix.Share.ID
	req.AddCookie(&http.Cookie{Name: cookieName, Value: fix.ShareJWT, Path: "/"})

	// Add share_id query param
	q := req.URL.Query()
	q.Set("share_id", fix.Share.ID)
	req.URL.RawQuery = q.Encode()

	rec := httptest.NewRecorder()
	fix.Router.ServeHTTP(rec, req)
	return rec
}

// makeShareFileReqNoToken makes a request without share JWT.
func makeShareFileReqNoToken(t *testing.T, fix *shareFileFixture, method, urlPath string) *httptest.ResponseRecorder {
	t.Helper()
	req := httptest.NewRequest(method, urlPath, nil)
	q := req.URL.Query()
	q.Set("share_id", fix.Share.ID)
	req.URL.RawQuery = q.Encode()
	rec := httptest.NewRecorder()
	fix.Router.ServeHTTP(rec, req)
	return rec
}

// makeShareFileMultipartReq makes a multipart upload request with share JWT cookie and share_id query param.
func makeShareFileMultipartReq(t *testing.T, fix *shareFileFixture, method, urlPath, destination string, fileData []byte) *httptest.ResponseRecorder {
	t.Helper()

	var buf bytes.Buffer
	w := multipart.NewWriter(&buf)
	_ = w.WriteField("identifier", "test-upload")
	_ = w.WriteField("destination", destination)
	_ = w.WriteField("filename", "testfile.txt")
	_ = w.WriteField("chunkNumber", "1")
	_ = w.WriteField("chunkSize", "1024")
	_ = w.WriteField("totalChunks", "1")
	_ = w.WriteField("fileSize", "4")
	part, err := w.CreateFormFile("chunk", "testfile.txt")
	require.NoError(t, err)
	_, err = part.Write(fileData)
	require.NoError(t, err)
	require.NoError(t, w.Close())

	req := httptest.NewRequest(method, urlPath, &buf)
	req.Header.Set("Content-Type", w.FormDataContentType())
	cookieName := "shareJwt_" + fix.Share.ID
	req.AddCookie(&http.Cookie{Name: cookieName, Value: fix.ShareJWT, Path: "/"})
	q := req.URL.Query()
	q.Set("share_id", fix.Share.ID)
	req.URL.RawQuery = q.Encode()

	rec := httptest.NewRecorder()
	fix.Router.ServeHTTP(rec, req)
	return rec
}

// ---------------------------------------------------------------------------
// Share File List
// ---------------------------------------------------------------------------

func TestShareFileList_Valid(t *testing.T) {
	fix := setupShareFileRouter(t, "view")

	rec := makeShareFileReq(t, fix, http.MethodGet, "/api/share/file/list", nil)
	require.Equal(t, http.StatusOK, rec.Code)

	var resp map[string]interface{}
	require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &resp))

	data := resp["data"].(map[string]interface{})
	assert.Equal(t, "/", data["path"])
	items, ok := data["items"].([]interface{})
	require.True(t, ok)
	assert.GreaterOrEqual(t, len(items), 1)
}

func TestShareFileList_PathTraversal(t *testing.T) {
	fix := setupShareFileRouter(t, "view")

	// Request a path that tries to escape the authorized root
	rec := makeShareFileReq(t, fix, http.MethodGet, "/api/share/file/list?path=../../outside", nil)
	assert.Equal(t, http.StatusForbidden, rec.Code)

	var resp map[string]interface{}
	require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &resp))
	assert.Contains(t, resp["error"], "Path traversal")
}

func TestShareFileList_NoToken(t *testing.T) {
	fix := setupShareFileRouter(t, "view")

	rec := makeShareFileReqNoToken(t, fix, http.MethodGet, "/api/share/file/list")
	assert.Equal(t, http.StatusUnauthorized, rec.Code)
}

func TestShareFileList_DirectoryItemCounts(t *testing.T) {
	fix := setupShareFileRouter(t, "view")
	sharedRoot := filepath.Join(fix.WorkDir, fix.Share.Path)

	require.NoError(t, os.MkdirAll(filepath.Join(sharedRoot, "empty"), 0o755))
	writeTestFile(t, sharedRoot, "single/only.txt", "one")
	writeTestFile(t, sharedRoot, "multiple/file.txt", "two")
	writeTestFile(t, sharedRoot, "multiple/nested/deep.txt", "not recursively counted")
	writeTestFile(t, sharedRoot, "hidden/visible.txt", "visible")
	writeTestFile(t, sharedRoot, "hidden/.hidden-file", "hidden")
	writeTestFile(t, sharedRoot, "hidden/.hidden-directory/nested.txt", "hidden directory")
	writeTestFile(t, sharedRoot, ".hidden-file", "hidden")
	writeTestFile(t, sharedRoot, ".hidden-directory/child.txt", "hidden directory")
	writeTestFile(t, sharedRoot, ".cloud_reserve/internal.txt", "system")
	writeTestFile(t, sharedRoot, ".cloud_delete/legacy.txt", "system")

	rec := makeShareFileReq(t, fix, http.MethodGet, "/api/share/file/list", nil)
	require.Equal(t, http.StatusOK, rec.Code)

	data := testutil.DecodeData(t, rec)
	assert.Equal(t, "/", data["path"])
	items := fileListItemsByName(t, data)
	requireDirectoryItemCount(t, items["empty"], 0)
	requireDirectoryItemCount(t, items["single"], 1)
	requireDirectoryItemCount(t, items["multiple"], 2)
	requireDirectoryItemCount(t, items["hidden"], 1)
	requireDirectoryItemCount(t, items["nested"], 1)
	assert.NotContains(t, items["readme.txt"], "item_count")
	assert.NotContains(t, items["readme.txt"], "isShared")
	assert.NotContains(t, items, ".cloud_reserve")
	assert.NotContains(t, items, ".cloud_delete")

	rec = makeShareFileReq(t, fix, http.MethodGet, "/api/share/file/list?showHidden=true", nil)
	require.Equal(t, http.StatusOK, rec.Code)

	items = fileListItemsByName(t, testutil.DecodeData(t, rec))
	requireDirectoryItemCount(t, items["hidden"], 3)
	requireDirectoryItemCount(t, items[".hidden-directory"], 1)
	assert.NotContains(t, items[".hidden-file"], "item_count")
	assert.NotContains(t, items, ".cloud_reserve")
	assert.NotContains(t, items, ".cloud_delete")
}

func TestShareFileList_NestedDirectoryCounts(t *testing.T) {
	fix := setupShareFileRouter(t, "view")
	nestedRoot := filepath.Join(fix.WorkDir, fix.Share.Path, "nested")
	writeTestFile(t, nestedRoot, "child/first.txt", "one")
	writeTestFile(t, nestedRoot, "child/second.txt", "two")
	writeTestFile(t, nestedRoot, "child/.hidden.txt", "hidden")
	writeTestFile(t, nestedRoot, "sibling/only.txt", "one")

	rec := makeShareFileReq(t, fix, http.MethodGet, "/api/share/file/list?path=nested", nil)
	require.Equal(t, http.StatusOK, rec.Code)

	data := testutil.DecodeData(t, rec)
	assert.Equal(t, "/nested", data["path"])
	items := fileListItemsByName(t, data)
	requireDirectoryItemCount(t, items["child"], 2)
	requireDirectoryItemCount(t, items["sibling"], 1)
	assert.NotContains(t, items["data.bin"], "item_count")
	assert.NotContains(t, items["data.bin"], "isShared")
}

func TestShareFileList_RecycleBinVirtualPathCounts(t *testing.T) {
	fix := setupShareFileRouterForPath(t, "view", "/.cloud_delete")
	bin := util.RecycleBinPath(fix.WorkDir)

	writeTestFile(t, bin, "restored/visible.txt", "visible")
	writeTestFile(t, bin, "restored/.hidden-file", "hidden")
	writeTestFile(t, bin, "restored/nested/deep.txt", "not recursively counted")
	writeTestFile(t, bin, "restored/.hidden-directory/child.txt", "hidden directory")
	writeTestFile(t, bin, ".hidden-bin-file", "hidden")
	writeTestFile(t, bin, ".hidden-bin-directory/child.txt", "hidden directory")
	writeTestFile(t, bin, ".cloud_reserve/internal.txt", "system")
	writeTestFile(t, bin, ".cloud_delete/legacy.txt", "system")

	rec := makeShareFileReq(t, fix, http.MethodGet, "/api/share/file/list", nil)
	require.Equal(t, http.StatusOK, rec.Code)

	data := testutil.DecodeData(t, rec)
	assert.Equal(t, "/", data["path"])
	assert.Equal(t, "/.cloud_delete", data["share_root"])
	items := fileListItemsByName(t, data)
	requireDirectoryItemCount(t, items["restored"], 2)
	requireDirectoryItemCount(t, items["nested"], 1)
	assert.NotContains(t, items, ".hidden-bin-file")
	assert.NotContains(t, items, ".hidden-bin-directory")

	rec = makeShareFileReq(t, fix, http.MethodGet, "/api/share/file/list?showHidden=true", nil)
	require.Equal(t, http.StatusOK, rec.Code)

	items = fileListItemsByName(t, testutil.DecodeData(t, rec))
	requireDirectoryItemCount(t, items["restored"], 4)
	requireDirectoryItemCount(t, items[".hidden-bin-directory"], 1)
	assert.NotContains(t, items[".hidden-bin-file"], "item_count")
	assert.NotContains(t, items, ".cloud_reserve")
	assert.NotContains(t, items, ".cloud_delete")
}

func TestShareFileList_UnreadableDirectoryCountIsOmitted(t *testing.T) {
	fix := setupShareFileRouter(t, "view")
	sharedRoot := filepath.Join(fix.WorkDir, fix.Share.Path)

	createUnreadableTestDirectory(t, filepath.Join(sharedRoot, "unreadable"))
	writeTestFile(t, sharedRoot, "readable/file.txt", "readable")

	rec := makeShareFileReq(t, fix, http.MethodGet, "/api/share/file/list", nil)
	require.Equal(t, http.StatusOK, rec.Code)

	items := fileListItemsByName(t, testutil.DecodeData(t, rec))
	require.Contains(t, items, "unreadable")
	assert.NotContains(t, items["unreadable"], "item_count")
	requireDirectoryItemCount(t, items["readable"], 1)
	requireDirectoryItemCount(t, items["nested"], 1)
}

func TestShareFileList_RejectsSymlinkEscapes(t *testing.T) {
	fix := setupShareFileRouter(t, "view")
	sharedRoot := filepath.Join(fix.WorkDir, fix.Share.Path)
	outside := filepath.Join(fix.WorkDir, "outside")
	private := filepath.Join(fix.WorkDir, "private")
	require.NoError(t, os.MkdirAll(private, 0o755))
	writeTestFile(t, private, "secret.txt", "unauthorized")
	bin := filepath.Join(fix.WorkDir, ".cloud_reserve", ".cloud_delete")
	writeTestFile(t, bin, "recycle-secret.txt", "unauthorized")

	require.NoError(t, os.Symlink(outside, filepath.Join(sharedRoot, "outside-link")))
	require.NoError(t, os.Symlink(private, filepath.Join(sharedRoot, "private-link")))
	require.NoError(t, os.Symlink(bin, filepath.Join(sharedRoot, "recycle-link")))

	rec := makeShareFileReq(t, fix, http.MethodGet, "/api/share/file/list?showHidden=true", nil)
	require.Equal(t, http.StatusOK, rec.Code)
	items := fileListItemsByName(t, testutil.DecodeData(t, rec))
	assert.NotContains(t, items, "secret.txt")
	assert.NotContains(t, items, "recycle-secret.txt")
	assert.NotContains(t, items["outside-link"], "item_count")
	assert.NotContains(t, items["private-link"], "item_count")
	assert.NotContains(t, items["recycle-link"], "item_count")

	for _, path := range []string{"outside-link", "private-link", "recycle-link"} {
		rec = makeShareFileReq(t, fix, http.MethodGet, "/api/share/file/list?path="+path, nil)
		assert.Equal(t, http.StatusForbidden, rec.Code, "symlink path %q must stay within the share", path)
		assert.NotContains(t, rec.Body.String(), "secret")
	}
}

func TestShareFileList_RejectsShareRootSymlinkEscape(t *testing.T) {
	fix := setupShareFileRouter(t, "view")
	sharedRoot := filepath.Join(fix.WorkDir, fix.Share.Path)
	outside := t.TempDir()
	writeTestFile(t, outside, "secret.txt", "unauthorized")
	require.NoError(t, os.RemoveAll(sharedRoot))
	require.NoError(t, os.Symlink(outside, sharedRoot))

	rec := makeShareFileReq(t, fix, http.MethodGet, "/api/share/file/list", nil)
	assert.Equal(t, http.StatusForbidden, rec.Code)
	assert.NotContains(t, rec.Body.String(), "secret")
}

func TestShareFileList_RootShareCannotEnumerateRecycleBin(t *testing.T) {
	fix := setupShareFileRouterForPath(t, "view", "/")
	bin := util.RecycleBinPath(fix.WorkDir)
	writeTestFile(t, bin, "recycle-secret.txt", "deleted content")

	listing := makeShareFileReq(t, fix, http.MethodGet, "/api/share/file/list?path=/.cloud_delete", nil)
	assert.Equal(t, http.StatusForbidden, listing.Code)
	assert.NotContains(t, listing.Body.String(), "recycle-secret")

	download := makeShareFileReq(t, fix, http.MethodGet, "/api/share/file/download?source=/", nil)
	require.Equal(t, http.StatusOK, download.Code)
	assert.NotContains(t, download.Body.String(), "deleted content")

	directDownload := makeShareFileReq(t, fix, http.MethodGet, "/api/share/file/download?source=/.cloud_delete/recycle-secret.txt", nil)
	assert.Equal(t, http.StatusForbidden, directDownload.Code)
}

func TestShareFileList_RejectsRecycleBinSymlinkEscape(t *testing.T) {
	fix := setupShareFileRouterForPath(t, "view", util.RecycleBinVirtualPath)
	bin := util.RecycleBinPath(fix.WorkDir)
	other := filepath.Join(fix.WorkDir, "other")
	writeTestFile(t, other, "secret.txt", "outside authorized bin")
	require.NoError(t, os.Symlink(other, filepath.Join(bin, "link")))

	fix.Share.Path = util.RecycleBinVirtualPath + "/link"
	_, err := config.DB.Exec(`UPDATE sharing_info SET path = ? WHERE id = ?`, fix.Share.Path, fix.Share.ID)
	require.NoError(t, err)
	token, err := middleware.GenerateShareJWT(fix.Auth.JWT, fix.Share.ID, fix.Share.Path, "view", config.AppConfig.Auth.ShareJwtMaxAge)
	require.NoError(t, err)
	fix.ShareJWT = token

	rec := makeShareFileReq(t, fix, http.MethodGet, "/api/share/file/list", nil)
	assert.Equal(t, http.StatusForbidden, rec.Code)
	assert.NotContains(t, rec.Body.String(), "outside authorized bin")
}

func TestShareFileList_RecycleBinRootMetadata(t *testing.T) {
	fix := setupShareFileRouterForPath(t, "modify", util.RecycleBinVirtualPath)

	rec := makeShareFileReq(t, fix, http.MethodGet, "/api/share/file/list", nil)
	require.Equal(t, http.StatusOK, rec.Code)
	data := testutil.DecodeData(t, rec)
	assert.Equal(t, true, data["is_recycle_bin"])
	assert.Equal(t, util.RecycleBinVirtualPath, data["share_root"])
}

// ---------------------------------------------------------------------------
// Share File Download
// ---------------------------------------------------------------------------

func TestShareFileDownload_Valid(t *testing.T) {
	fix := setupShareFileRouter(t, "view")

	rec := makeShareFileReq(t, fix, http.MethodGet, "/api/share/file/download?source=readme.txt", nil)
	require.Equal(t, http.StatusOK, rec.Code)
	assert.Equal(t, "hello share world\n", rec.Body.String())
}

func TestShareFileDownload_RejectsSymlinkEscape(t *testing.T) {
	fix := setupShareFileRouter(t, "view")
	sharedRoot := filepath.Join(fix.WorkDir, fix.Share.Path)
	outsideFile := filepath.Join(fix.WorkDir, "outside", "secret.txt")
	require.NoError(t, os.Symlink(outsideFile, filepath.Join(sharedRoot, "escape.txt")))

	rec := makeShareFileReq(t, fix, http.MethodGet, "/api/share/file/download?source=escape.txt", nil)
	assert.Equal(t, http.StatusForbidden, rec.Code)
	assert.NotContains(t, rec.Body.String(), "secret")
}

func TestShareFileDownload_MissingSourceReturnsNotFound(t *testing.T) {
	fix := setupShareFileRouter(t, "view")

	rec := makeShareFileReq(t, fix, http.MethodGet, "/api/share/file/download?source=missing.txt", nil)
	assert.Equal(t, http.StatusNotFound, rec.Code)
}

func TestShareFileDownload_SkipsMissingSource(t *testing.T) {
	fix := setupShareFileRouter(t, "view")
	writeTestFile(t, filepath.Join(fix.WorkDir, fix.Share.Path), "second.txt", "second file")

	rec := makeShareFileReq(t, fix, http.MethodGet, "/api/share/file/download?source=missing.txt&source=second.txt", nil)
	require.Equal(t, http.StatusOK, rec.Code)
	assert.Equal(t, "second file", rec.Body.String())
}

func TestShareFileDownload_OutsidePath(t *testing.T) {
	fix := setupShareFileRouter(t, "view")

	rec := makeShareFileReq(t, fix, http.MethodGet, "/api/share/file/download?source=../../outside/secret.txt", nil)
	assert.Equal(t, http.StatusForbidden, rec.Code)

	var resp map[string]interface{}
	require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &resp))
	assert.Contains(t, resp["error"], "Path traversal")
}

// ---------------------------------------------------------------------------
// Share File Modify — Denied for View
// ---------------------------------------------------------------------------

func TestShareFileModify_DeniedView(t *testing.T) {
	fix := setupShareFileRouter(t, "view")

	// Attempt rename on view-only share
	renameBody := map[string]string{
		"source":  "readme.txt",
		"newName": "newname.txt",
	}
	rec := makeShareFileReq(t, fix, http.MethodPost, "/api/share/file/rename", renameBody)
	assert.Equal(t, http.StatusForbidden, rec.Code)

	// Attempt delete on view-only share
	deleteBody := map[string]interface{}{
		"sources": []string{"readme.txt"},
	}
	rec2 := makeShareFileReq(t, fix, http.MethodPost, "/api/share/file/delete", deleteBody)
	assert.Equal(t, http.StatusForbidden, rec2.Code)

	// Attempt upload on view-only share
	rec3 := makeShareFileMultipartReq(t, fix, http.MethodPost, "/api/share/file/upload-chunk", "readme.txt", []byte("data"))
	assert.Equal(t, http.StatusForbidden, rec3.Code)
}

// ---------------------------------------------------------------------------
// Single-file share — always read-only
// ---------------------------------------------------------------------------

// TestShareFileList_SingleFile verifies a single-file share still lists (and
// therefore can be viewed/downloaded) after the modification restriction.
func TestShareFileList_SingleFile(t *testing.T) {
	fix := setupSingleFileShareRouter(t, "modify")

	rec := makeShareFileReq(t, fix, http.MethodGet, "/api/share/file/list", nil)
	require.Equal(t, http.StatusOK, rec.Code)

	var resp map[string]interface{}
	require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &resp))
	data := resp["data"].(map[string]interface{})
	assert.Equal(t, true, data["is_single_file"])
	items := fileListItemsByName(t, data)
	require.Len(t, items, 1)
	assert.NotContains(t, items["single.txt"], "item_count")
	assert.NotContains(t, items["single.txt"], "isShared")
}

func TestShareFileList_HiddenSingleFileRemainsDownloadable(t *testing.T) {
	fix := setupSingleFileShareRouter(t, "view")
	require.NoError(t, os.Rename(filepath.Join(fix.WorkDir, "single.txt"), filepath.Join(fix.WorkDir, ".hidden.txt")))
	fix.Share.Path = ".hidden.txt"
	_, err := config.DB.Exec(`UPDATE sharing_info SET path = ? WHERE id = ?`, fix.Share.Path, fix.Share.ID)
	require.NoError(t, err)
	token, err := middleware.GenerateShareJWT(fix.Auth.JWT, fix.Share.ID, fix.Share.Path, "view", config.AppConfig.Auth.ShareJwtMaxAge)
	require.NoError(t, err)
	fix.ShareJWT = token

	rec := makeShareFileReq(t, fix, http.MethodGet, "/api/share/file/list?showHidden=false", nil)
	require.Equal(t, http.StatusOK, rec.Code)
	data := testutil.DecodeData(t, rec)
	assert.Equal(t, true, data["is_single_file"])
	items := fileListItemsByName(t, data)
	require.Len(t, items, 1)
	assert.Contains(t, items, ".hidden.txt")

	download := makeShareFileReq(t, fix, http.MethodGet, "/api/share/file/download?source=/", nil)
	require.Equal(t, http.StatusOK, download.Code)
	assert.Equal(t, "single file share\n", download.Body.String())
}

// TestShareFileModify_DeniedSingleFile verifies that even a share token carrying
// "modify" authority cannot change a single-file share. Renaming or deleting the
// file would break the share link, so all modify endpoints must be rejected.
func TestShareFileModify_DeniedSingleFile(t *testing.T) {
	fix := setupSingleFileShareRouter(t, "modify")

	renameBody := map[string]string{
		"source":  "/",
		"newName": "renamed.txt",
	}
	rec := makeShareFileReq(t, fix, http.MethodPost, "/api/share/file/rename", renameBody)
	assert.Equal(t, http.StatusForbidden, rec.Code)

	deleteBody := map[string]interface{}{
		"sources": []string{"/"},
	}
	rec2 := makeShareFileReq(t, fix, http.MethodPost, "/api/share/file/delete", deleteBody)
	assert.Equal(t, http.StatusForbidden, rec2.Code)

	folderBody := map[string]string{
		"dir":        "",
		"folderName": "newfolder",
	}
	rec3 := makeShareFileReq(t, fix, http.MethodPost, "/api/share/file/create-folder", folderBody)
	assert.Equal(t, http.StatusForbidden, rec3.Code)

	rec4 := makeShareFileMultipartReq(t, fix, http.MethodPost, "/api/share/file/upload-chunk", "", []byte("data"))
	assert.Equal(t, http.StatusForbidden, rec4.Code)

	// The shared file must be untouched.
	content, err := os.ReadFile(filepath.Join(fix.WorkDir, "single.txt"))
	require.NoError(t, err)
	assert.Equal(t, "single file share\n", string(content))
}

// ---------------------------------------------------------------------------
// Share File Modify — Allowed for Modify
// ---------------------------------------------------------------------------

func TestShareFileModify_AllowedModify(t *testing.T) {
	fix := setupShareFileRouter(t, "modify")

	// Test rename
	renameBody := map[string]string{
		"source":  "readme.txt",
		"newName": "renamed.txt",
	}
	rec := makeShareFileReq(t, fix, http.MethodPost, "/api/share/file/rename", renameBody)
	assert.Equal(t, http.StatusOK, rec.Code)
	resp := testutil.DecodeData(t, rec)
	assert.Equal(t, "File renamed successfully", resp["message"])

	// Verify file was renamed
	_, err := os.Stat(filepath.Join(fix.WorkDir, "shared_subdir", "renamed.txt"))
	assert.NoError(t, err)

	// Test create folder
	folderBody := map[string]string{
		"dir":        "",
		"folderName": "newfolder",
	}
	rec2 := makeShareFileReq(t, fix, http.MethodPost, "/api/share/file/create-folder", folderBody)
	assert.Equal(t, http.StatusOK, rec2.Code)

	// Verify folder was created
	info, err := os.Stat(filepath.Join(fix.WorkDir, "shared_subdir", "newfolder"))
	assert.NoError(t, err)
	assert.True(t, info.IsDir())

	// Test copy
	copyBody := map[string]interface{}{
		"sources": []string{"renamed.txt"},
		"destDir": "newfolder",
	}
	rec3 := makeShareFileReq(t, fix, http.MethodPost, "/api/share/file/copy", copyBody)
	assert.Equal(t, http.StatusOK, rec3.Code)

	// The worker barrier includes the copy's completion broadcast.
	waitForJobQueue(t)
	_, err = os.Stat(filepath.Join(fix.WorkDir, "shared_subdir", "newfolder", "renamed.txt"))
	require.NoError(t, err)

	// Test move
	moveBody := map[string]interface{}{
		"sources": []string{"nested"},
		"destDir": "newfolder",
	}
	rec4 := makeShareFileReq(t, fix, http.MethodPost, "/api/share/file/move", moveBody)
	assert.Equal(t, http.StatusOK, rec4.Code)

	waitForJobQueue(t)
	_, err = os.Stat(filepath.Join(fix.WorkDir, "shared_subdir", "newfolder", "nested"))
	require.NoError(t, err)

	// Test delete (soft delete moves to recycle)
	deleteBody := map[string]interface{}{
		"sources": []string{"renamed.txt"},
	}
	rec5 := makeShareFileReq(t, fix, http.MethodPost, "/api/share/file/delete", deleteBody)
	assert.Equal(t, http.StatusOK, rec5.Code)

	waitForJobQueue(t)
	_, err = os.Stat(filepath.Join(fix.WorkDir, "shared_subdir", "renamed.txt"))
	assert.True(t, os.IsNotExist(err))
}

// ---------------------------------------------------------------------------
// Share File Rename — edge cases
// ---------------------------------------------------------------------------

func TestShareFileRename_Valid(t *testing.T) {
	fix := setupShareFileRouter(t, "modify")

	body := map[string]string{
		"source":  "readme.txt",
		"newName": "new_readme.txt",
	}
	rec := makeShareFileReq(t, fix, http.MethodPost, "/api/share/file/rename", body)
	assert.Equal(t, http.StatusOK, rec.Code)

	resp := testutil.DecodeData(t, rec)
	assert.Equal(t, "File renamed successfully", resp["message"])
}

// ---------------------------------------------------------------------------
// Share File Delete
// ---------------------------------------------------------------------------

func TestShareFileDelete_Authored(t *testing.T) {
	fix := setupShareFileRouter(t, "modify")

	body := map[string]interface{}{
		"sources": []string{"readme.txt"},
	}
	rec := makeShareFileReq(t, fix, http.MethodPost, "/api/share/file/delete", body)
	assert.Equal(t, http.StatusOK, rec.Code)

	resp := testutil.DecodeData(t, rec)
	assert.Equal(t, "Files deleted successfully", resp["message"])

	waitForJobQueue(t)
	_, err := os.Stat(filepath.Join(fix.WorkDir, "shared_subdir", "readme.txt"))
	assert.True(t, os.IsNotExist(err))
}

// ---------------------------------------------------------------------------
// Share File Upload — Idempotent Replay
// ---------------------------------------------------------------------------

// TestShareFileUpload_FinalChunkReplayIsIdempotent covers a lost response after
// the merge: replaying the final chunk must return the same path, not a
// "Missing chunk" error or a duplicate file.
func TestShareFileUpload_FinalChunkReplayIsIdempotent(t *testing.T) {
	fix := setupShareFileRouter(t, "modify")

	// An empty destination resolves to the share root (shared_subdir).
	first := makeShareFileMultipartReq(t, fix, http.MethodPost, "/api/share/file/upload-chunk", "", []byte("share payload"))
	require.Equal(t, http.StatusOK, first.Code)
	firstResp := testutil.DecodeData(t, first)
	assert.Equal(t, "done", firstResp["status"])

	second := makeShareFileMultipartReq(t, fix, http.MethodPost, "/api/share/file/upload-chunk", "", []byte("share payload"))
	require.Equal(t, http.StatusOK, second.Code)
	secondResp := testutil.DecodeData(t, second)
	assert.Equal(t, "done", secondResp["status"])
	assert.Equal(t, firstResp["path"], secondResp["path"])

	matches, err := filepath.Glob(filepath.Join(fix.WorkDir, "shared_subdir", "testfile*.txt"))
	require.NoError(t, err)
	assert.Len(t, matches, 1, "replay must not create a duplicate file")

	content, err := os.ReadFile(filepath.Join(fix.WorkDir, "shared_subdir", "testfile.txt"))
	require.NoError(t, err)
	assert.Equal(t, "share payload", string(content))
}
