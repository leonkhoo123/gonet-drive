package controller_test

import (
	"net/http"
	"net/url"
	"path/filepath"
	"testing"
	"time"

	"go-file-server/internal/config"
	"go-file-server/internal/testutil"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"golang.org/x/crypto/bcrypt"
)

func sharePermissionPath(fix *shareFileFixture) string {
	return "/api/share/check-permission/" + url.PathEscape(fix.Share.ID)
}

func updateShareAuthority(t *testing.T, fix *shareFileFixture, authority string) {
	t.Helper()
	_, err := config.DB.Exec(`UPDATE sharing_info SET authority = ? WHERE id = ?`, authority, fix.Share.ID)
	require.NoError(t, err)
	fix.Share.Authority = authority
}

func updateSharePath(t *testing.T, fix *shareFileFixture, sharePath string) {
	t.Helper()
	_, err := config.DB.Exec(`UPDATE sharing_info SET path = ? WHERE id = ?`, sharePath, fix.Share.ID)
	require.NoError(t, err)
	fix.Share.Path = sharePath
}

func TestShareJWT_AuthorityChangesConstrainPreviouslyIssuedTokens(t *testing.T) {
	fix := setupShareFileRouter(t, "modify")

	rec := makeShareFileReq(t, fix, http.MethodGet, sharePermissionPath(fix), nil)
	require.Equal(t, http.StatusOK, rec.Code)
	assert.Equal(t, "modify", testutil.DecodeData(t, rec)["authority"])

	updateShareAuthority(t, fix, "view")
	rec = makeShareFileReq(t, fix, http.MethodGet, sharePermissionPath(fix), nil)
	require.Equal(t, http.StatusOK, rec.Code)
	assert.Equal(t, "view", testutil.DecodeData(t, rec)["authority"])

	rename := map[string]string{"source": "readme.txt", "newName": "renamed.txt"}
	rec = makeShareFileReq(t, fix, http.MethodPost, "/api/share/file/rename", rename)
	assert.Equal(t, http.StatusForbidden, rec.Code)
	assert.FileExists(t, filepath.Join(fix.WorkDir, "shared_subdir", "readme.txt"))
}

func TestShareJWT_ViewTokenCannotGainModifyAuthority(t *testing.T) {
	fix := setupShareFileRouter(t, "view")
	updateShareAuthority(t, fix, "modify")
	rec := makeShareFileReq(t, fix, http.MethodGet, sharePermissionPath(fix), nil)
	require.Equal(t, http.StatusOK, rec.Code)
	assert.Equal(t, "view", testutil.DecodeData(t, rec)["authority"])
	rec = makeShareFileReq(t, fix, http.MethodPost, "/api/share/file/create-folder", map[string]string{"dir": "", "folderName": "denied"})
	assert.Equal(t, http.StatusForbidden, rec.Code)
	assert.NoDirExists(t, filepath.Join(fix.WorkDir, "shared_subdir", "denied"))
}

func TestShareJWT_DisjointPathChangeRequiresFreshVerification(t *testing.T) {
	fix := setupShareFileRouter(t, "modify")
	replacement := filepath.Join(fix.WorkDir, "replacement")
	writeTestFile(t, replacement, "replacement.txt", "replacement content")

	updateSharePath(t, fix, "replacement")
	rec := makeShareFileReq(t, fix, http.MethodGet, "/api/share/file/list", nil)
	assert.Equal(t, http.StatusUnauthorized, rec.Code, "disjoint current and original paths require fresh verification")
}

func TestShareJWT_NarrowerCurrentPathConstrainsRootToken(t *testing.T) {
	fix := setupShareFileRouterForPath(t, "modify", "/")
	writeTestFile(t, fix.WorkDir, "outside.txt", "outside old root share")
	writeTestFile(t, filepath.Join(fix.WorkDir, "shared_subdir"), "readme.txt", "current share content")
	updateSharePath(t, fix, "shared_subdir")
	rec := makeShareFileReq(t, fix, http.MethodGet, "/api/share/file/list", nil)
	require.Equal(t, http.StatusOK, rec.Code)
	items := fileListItemsByName(t, testutil.DecodeData(t, rec))
	assert.Contains(t, items, "readme.txt")
	assert.NotContains(t, items, "outside.txt")
}

func TestShareJWT_OrdinaryTokenCannotAcquireRecycleBinPath(t *testing.T) {
	fix := setupShareFileRouterForPath(t, "modify", "/")
	updateSharePath(t, fix, "/.cloud_delete")
	rec := makeShareFileReq(t, fix, http.MethodGet, "/api/share/file/list", nil)
	assert.Equal(t, http.StatusUnauthorized, rec.Code)
}

func TestShareJWT_BlockedAndDeletedSharesAreRejectedImmediately(t *testing.T) {
	fix := setupShareFileRouter(t, "modify")
	require.Equal(t, http.StatusOK, makeShareFileReq(t, fix, http.MethodGet, "/api/share/file/list", nil).Code)

	_, err := config.DB.Exec(`UPDATE sharing_info SET blocked = 1 WHERE id = ?`, fix.Share.ID)
	require.NoError(t, err)
	assert.Equal(t, http.StatusUnauthorized, makeShareFileReq(t, fix, http.MethodGet, "/api/share/file/list", nil).Code)
	assert.Equal(t, http.StatusUnauthorized, makeShareFileReq(t, fix, http.MethodGet, sharePermissionPath(fix), nil).Code)

	_, err = config.DB.Exec(`UPDATE sharing_info SET blocked = 0 WHERE id = ?`, fix.Share.ID)
	require.NoError(t, err)
	require.Equal(t, http.StatusOK, makeShareFileReq(t, fix, http.MethodGet, "/api/share/file/list", nil).Code)

	_, err = config.DB.Exec(`DELETE FROM sharing_info WHERE id = ?`, fix.Share.ID)
	require.NoError(t, err)
	assert.Equal(t, http.StatusUnauthorized, makeShareFileReq(t, fix, http.MethodGet, "/api/share/file/list", nil).Code)
}

func TestShareJWT_CurrentExpiryIsCheckedImmediately(t *testing.T) {
	fix := setupShareFileRouter(t, "modify")
	_, err := config.DB.Exec(`UPDATE sharing_info SET expires_at = ? WHERE id = ?`, time.Now().Add(-time.Hour), fix.Share.ID)
	require.NoError(t, err)
	assert.Equal(t, http.StatusUnauthorized, makeShareFileReq(t, fix, http.MethodGet, "/api/share/file/list", nil).Code)
}

func TestSharePermission_AndVerifyResponsesUseCurrentDatabaseState(t *testing.T) {
	fix := setupShareFileRouter(t, "modify")
	pinHash, err := bcrypt.GenerateFromPassword([]byte("1234"), bcrypt.MinCost)
	require.NoError(t, err)
	_, err = config.DB.Exec(`UPDATE sharing_info SET pin_hash = ? WHERE id = ?`, string(pinHash), fix.Share.ID)
	require.NoError(t, err)

	updateShareAuthority(t, fix, "view")
	updateSharePath(t, fix, "shared_subdir")
	body := map[string]string{"id": fix.Share.ID, "pin": "1234"}
	rec := makeShareFileReq(t, fix, http.MethodPost, "/api/share/verify", body)
	require.Equal(t, http.StatusOK, rec.Code)
	data := testutil.DecodeData(t, rec)
	assert.Equal(t, "view", data["authority"])
	assert.Equal(t, "shared_subdir", data["path"])
	assert.Equal(t, "shared_subdir", data["authorized_path"])
	assert.Equal(t, false, data["is_recycle_bin"])

	rec = makeShareFileReq(t, fix, http.MethodGet, sharePermissionPath(fix), nil)
	require.Equal(t, http.StatusOK, rec.Code)
	data = testutil.DecodeData(t, rec)
	assert.Equal(t, "view", data["authority"])
	assert.Equal(t, "/shared_subdir", data["path"])
	assert.Equal(t, "/shared_subdir", data["authorized_path"])
	assert.Equal(t, false, data["is_recycle_bin"])

	// Preserve the public token flow: the verification cookie can access the
	// current share immediately after PIN verification.
	assert.Equal(t, http.StatusOK, makeShareFileReq(t, fix, http.MethodGet, "/api/share/file/list", nil).Code)
}
