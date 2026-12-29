package service

import (
	"errors"
	"fmt"
	"net/http"
	"os"
	"path/filepath"

	"go-file-server/internal/config"
	"go-file-server/internal/httpx"
	"go-file-server/internal/util"

	"github.com/gin-gonic/gin"
)

// ErrRecycleBinForbidden identifies operations that the recycle-bin policy
// does not permit. Owner and guest listings/properties remain available, and
// permanent deletion remains available to the owner.
var ErrRecycleBinForbidden = errors.New("recycle bin operation is not allowed")

// ValidateOwnerRecycleBinPaths rejects owner mutations and downloads whose
// source or destination is inside the recycle bin. Invalid paths are left to
// the existing sanitizers so their established error handling is preserved.
func ValidateOwnerRecycleBinPaths(cfg *config.CloudConfig, paths []string) error {
	if cfg == nil {
		return fmt.Errorf("configuration is unavailable")
	}
	for _, requestedPath := range paths {
		inBin, err := ownerPathIsRecycleBin(cfg, requestedPath)
		if err != nil {
			continue
		}
		if inBin {
			return fmt.Errorf("%w: operation inside the recycle bin is not allowed", ErrRecycleBinForbidden)
		}
	}
	return nil
}

func ownerPathIsRecycleBin(cfg *config.CloudConfig, requestedPath string) (bool, error) {
	if isVirtualRecycleBinPath(requestedPath) {
		return true, nil
	}

	absRepoRoot, err := util.CanonicalRepoRoot(cfg.Server.FileRoot)
	if err != nil {
		return false, err
	}
	lexicalPath, err := util.SanitizeRepoPath(absRepoRoot, requestedPath)
	if err != nil {
		return false, err
	}
	binLexicalRoot := util.RecycleBinPath(absRepoRoot)
	if isPathWithinRoot(binLexicalRoot, lexicalPath) {
		return true, nil
	}

	realTarget, err := resolveOwnerRealTarget(lexicalPath)
	if err != nil {
		if os.IsNotExist(err) {
			return false, nil
		}
		return false, err
	}
	realBinRoot, err := filepath.EvalSymlinks(binLexicalRoot)
	if err != nil {
		return false, nil
	}
	return isPathWithinRoot(filepath.Clean(realBinRoot), realTarget), nil
}

// resolveOwnerRealTarget resolves an existing path, or the nearest existing
// ancestor plus the missing suffix for a new destination. Thus a missing child
// below a symlink pointing into the bin is recognized as being inside the bin.
func resolveOwnerRealTarget(lexicalPath string) (string, error) {
	if _, err := os.Stat(lexicalPath); err == nil {
		return filepath.EvalSymlinks(lexicalPath)
	} else if !os.IsNotExist(err) {
		return "", err
	}

	ancestor := lexicalPath
	for {
		if _, err := os.Lstat(ancestor); err == nil {
			if ancestor == lexicalPath {
				// A dangling final symlink is handled by existing no-follow
				// upload/rename logic rather than guessed from its target.
				return "", os.ErrNotExist
			}
			realAncestor, evalErr := filepath.EvalSymlinks(ancestor)
			if evalErr != nil {
				return "", evalErr
			}
			missingRelative, relErr := filepath.Rel(ancestor, lexicalPath)
			if relErr != nil {
				return "", relErr
			}
			return filepath.Join(filepath.Clean(realAncestor), missingRelative), nil
		} else if !os.IsNotExist(err) {
			return "", err
		}
		parent := filepath.Dir(ancestor)
		if parent == ancestor {
			return "", os.ErrNotExist
		}
		ancestor = parent
	}
}

func rejectOwnerRecycleBinMedia(c *gin.Context, cfg *config.CloudConfig, requestedPath string) bool {
	inBin, err := ownerPathIsRecycleBin(cfg, requestedPath)
	if err != nil || !inBin {
		return false
	}
	httpx.Abort(c, http.StatusForbidden, "Media access is not allowed inside the recycle bin")
	return true
}
