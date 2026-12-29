package middleware

import (
	"database/sql"
	"errors"
	"fmt"
	"go-file-server/internal/config"
	"go-file-server/internal/httpx"
	"go-file-server/internal/model"
	"go-file-server/internal/repository"
	"go-file-server/internal/util"
	"net/http"
	"os"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/golang-jwt/jwt/v5"
	gonetjwt "github.com/leonkhoo123/gonet-auth/jwt"
)

type ShareTokenClaims struct {
	ShareID        string
	AuthorizedPath string
	Authority      string
}

// ErrSharePermissionsChanged means an otherwise valid old token can no longer
// represent the current database share without broadening its original access.
var ErrSharePermissionsChanged = errors.New("share permissions changed; verify the share again")

// GenerateShareJWT signs a share token with the library-managed JWT secret.
// The token carries the share ID, authorized path and authority as custom claims.
func GenerateShareJWT(jwtSvc *gonetjwt.Service, shareID, authorizedPath, authority string, d time.Duration) (string, error) {
	return jwtSvc.GenerateCustomToken(map[string]any{
		"share_id":        shareID,
		"authorized_path": authorizedPath,
		"authority":       authority,
	}, d)
}

// ValidateShareToken verifies a share token against the library-managed secret
// (with key-rotation fallback) and extracts the share claims.
func ValidateShareToken(jwtSvc *gonetjwt.Service, tokenStr string) (*ShareTokenClaims, error) {
	parsed, err := jwtSvc.ValidateCustomToken(tokenStr)
	if err != nil {
		return nil, err
	}
	mc, ok := parsed.Claims.(*jwt.MapClaims)
	if !ok {
		return nil, fmt.Errorf("unexpected claims type")
	}
	shareID, _ := (*mc)["share_id"].(string)
	path, _ := (*mc)["authorized_path"].(string)
	authority, _ := (*mc)["authority"].(string)
	if shareID == "" || path == "" || authority == "" {
		return nil, fmt.Errorf("missing required share claims")
	}
	if authority != "view" && authority != "modify" {
		return nil, fmt.Errorf("invalid share authority")
	}
	return &ShareTokenClaims{ShareID: shareID, AuthorizedPath: path, Authority: authority}, nil
}

// EffectiveShareClaims combines a validated token with the current database
// row. The database supplies the current authorized path, but an old token may
// only retain access to its original path or a narrower descendant, and may
// never gain modify authority it did not originally have. Moving an ordinary
// share into the recycle-bin namespace also requires fresh verification.
func EffectiveShareClaims(claims *ShareTokenClaims, share *model.SharingInfo) (*ShareTokenClaims, error) {
	if claims == nil || share == nil || claims.ShareID != share.ID {
		return nil, ErrSharePermissionsChanged
	}
	if claims.Authority != "view" && claims.Authority != "modify" {
		return nil, ErrSharePermissionsChanged
	}
	if share.Authority != "view" && share.Authority != "modify" {
		return nil, ErrSharePermissionsChanged
	}

	claimPath, err := util.NormalizeRepoClientPath(claims.AuthorizedPath)
	if err != nil {
		return nil, ErrSharePermissionsChanged
	}
	currentPath, err := util.NormalizeRepoClientPath(share.Path)
	if err != nil {
		return nil, ErrSharePermissionsChanged
	}
	if !util.ClientPathWithinRoot(claimPath, currentPath) {
		return nil, ErrSharePermissionsChanged
	}
	claimInBin := claimPath == util.RecycleBinVirtualPath || strings.HasPrefix(claimPath, util.RecycleBinVirtualPath+"/")
	currentInBin := currentPath == util.RecycleBinVirtualPath || strings.HasPrefix(currentPath, util.RecycleBinVirtualPath+"/")
	if currentInBin && !claimInBin {
		return nil, ErrSharePermissionsChanged
	}

	authority := "view"
	if claims.Authority == "modify" && share.Authority == "modify" {
		authority = "modify"
	}
	return &ShareTokenClaims{
		ShareID:        share.ID,
		AuthorizedPath: currentPath,
		Authority:      authority,
	}, nil
}

// ShareAuthMiddleware verifies the shareJwt token on share endpoints and reads
// the current share row so deleted, blocked, expired, or narrowed shares cannot
// keep using stale token claims.
func ShareAuthMiddleware(cfg *config.CloudConfig, shareRepo repository.SharingRepository, jwtSvc *gonetjwt.Service) gin.HandlerFunc {
	return func(c *gin.Context) {
		shareID := c.GetHeader("X-Share-Id")
		if shareID == "" {
			shareID = c.Query("share_id")
		}
		if shareID == "" {
			httpx.Abort(c, http.StatusBadRequest, "missing share_id in request")
			return
		}

		tokenStr, err := util.GetShareJwt(c, cfg, shareID)
		if err != nil {
			authHeader := c.GetHeader("Authorization")
			if authHeader == "" {
				httpx.Abort(c, http.StatusUnauthorized, "missing share token")
				return
			}
			tokenStr = strings.TrimPrefix(authHeader, "Bearer ")
		}

		claims, err := ValidateShareToken(jwtSvc, tokenStr)
		if err != nil || claims.ShareID != shareID {
			httpx.Abort(c, http.StatusUnauthorized, "invalid or expired share token")
			return
		}

		// Authority, path, expiry and block state are mutable. Read the current
		// row for every request instead of trusting claims cached in a long-lived
		// JWT (or an existence-only status cache).
		share, err := shareRepo.GetByID(claims.ShareID)
		if err != nil {
			if errors.Is(err, sql.ErrNoRows) {
				httpx.Abort(c, http.StatusUnauthorized, "share link no longer valid")
				return
			}
			httpx.Abort(c, http.StatusInternalServerError, "failed to validate share")
			return
		}

		if share.Blocked || (!share.IsNeverExpires() && !time.Now().Before(share.ExpiresAt)) {
			httpx.Abort(c, http.StatusUnauthorized, "share link no longer valid")
			return
		}

		currentClaims, err := EffectiveShareClaims(claims, share)
		if err != nil {
			httpx.Abort(c, http.StatusUnauthorized, ErrSharePermissionsChanged.Error())
			return
		}

		// All downstream path and authority decisions use the fresh DB state.
		c.Set("share_id", currentClaims.ShareID)
		c.Set("authorized_path", currentClaims.AuthorizedPath)
		c.Set("authority", currentClaims.Authority)
		c.Set("share_repository", shareRepo)
		c.Next()
	}
}

// ShareModifyAuthorityMiddleware ensures the shareJwt has 'modify' authority.
// It also rejects modification of single-file shares: such a share is bound to
// one exact path, so renaming or deleting the file would break the link. The
// check is done at request time so links issued before this restriction (or a
// share whose target changed into a file) are still blocked.
func ShareModifyAuthorityMiddleware(cfg *config.CloudConfig) gin.HandlerFunc {
	return func(c *gin.Context) {
		authority, exists := c.Get("authority")
		if !exists {
			httpx.Abort(c, http.StatusForbidden, "share link does not have modify authority")
			return
		}
		authStr, ok := authority.(string)
		if !ok || authStr != "modify" {
			httpx.Abort(c, http.StatusForbidden, "share link does not have modify authority")
			return
		}

		if cfg != nil {
			if authorizedPath, ok := c.Get("authorized_path"); ok {
				if p, ok := authorizedPath.(string); ok {
					if fullPath, err := util.SanitizeRepoPath(cfg.Server.FileRoot, p); err == nil {
						if info, statErr := os.Stat(fullPath); statErr == nil && !info.IsDir() {
							httpx.Abort(c, http.StatusForbidden, "modification is not allowed on a single-file share")
							return
						}
					}
				}
			}
		}

		c.Next()
	}
}
