package middleware

import (
	"testing"

	"go-file-server/internal/model"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestEffectiveShareClaims_CurrentDatabaseAuthorityNeverBroadensOldTokens(t *testing.T) {
	tests := []struct {
		name       string
		claimsPath string
		claimsAuth string
		sharePath  string
		shareAuth  string
		wantPath   string
		wantAuth   string
	}{
		{"modify downgraded to view", "/shared", "modify", "shared", "view", "/shared", "view"},
		{"old view does not gain modify", "/shared", "view", "/shared", "modify", "/shared", "view"},
		{"unchanged modify", "shared", "modify", "/shared", "modify", "/shared", "modify"},
		{"root token narrowed to current descendant", "/", "modify", "/shared/sub", "modify", "/shared/sub", "modify"},
		{"bin token narrowed inside bin", "/.cloud_delete", "view", "/.cloud_delete/sub", "view", "/.cloud_delete/sub", "view"},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			claims := &ShareTokenClaims{ShareID: "id", AuthorizedPath: tc.claimsPath, Authority: tc.claimsAuth}
			share := &model.SharingInfo{ID: "id", Path: tc.sharePath, Authority: tc.shareAuth}
			got, err := EffectiveShareClaims(claims, share)
			require.NoError(t, err)
			assert.Equal(t, tc.wantPath, got.AuthorizedPath)
			assert.Equal(t, tc.wantAuth, got.Authority)
		})
	}
}

func TestEffectiveShareClaims_RejectsPathExpansionAndNamespaceChanges(t *testing.T) {
	tests := []struct {
		name       string
		claimsPath string
		sharePath  string
	}{
		{"broader current root", "/shared", "/"},
		{"disjoint current path", "/shared", "/other"},
		{"ordinary token moved into bin", "/", "/.cloud_delete"},
		{"different share ID", "/shared", "/shared"},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			claims := &ShareTokenClaims{ShareID: "id", AuthorizedPath: tc.claimsPath, Authority: "modify"}
			shareID := "id"
			if tc.name == "different share ID" {
				shareID = "other"
			}
			share := &model.SharingInfo{ID: shareID, Path: tc.sharePath, Authority: "modify"}
			_, err := EffectiveShareClaims(claims, share)
			assert.ErrorIs(t, err, ErrSharePermissionsChanged)
		})
	}
}
