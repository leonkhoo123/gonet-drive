package service

import (
	"context"
	"fmt"
	"math"
	"os"
	"path/filepath"

	"github.com/h2non/bimg"

	"go-file-server/internal/logger"
	"go-file-server/internal/repository"
	"go-file-server/internal/util"
)

const ffmpegMemoryLimit = "524288000"

var thumbRepo repository.ThumbnailRepository

func SetThumbnailRepo(repo repository.ThumbnailRepository) {
	thumbRepo = repo
}

func GenerateVideoThumbnail(ctx context.Context, fullPath, thumbPath string) error {
	logger.L.Debug("generating video thumbnail", "input", fullPath, "output", thumbPath)
	cmd := util.NewCommand(ctx,
		"prlimit",
		"--as="+ffmpegMemoryLimit,
		"ffmpeg",
		"-loglevel", "error",
		"-threads", "1",
		"-ss", "00:00:00.000",
		"-i", fullPath,
		"-an",
		"-vframes", "1",
		"-vf", "scale='min(300,iw)':'min(300,ih)':force_original_aspect_ratio=decrease",
		"-c:v", "libwebp",
		"-y",
		thumbPath)

	if err := cmd.Run(); err != nil {
		os.Remove(thumbPath)
		return fmt.Errorf("ffmpeg: %w", err)
	}
	return nil
}

func GeneratePhotoThumbnail(ctx context.Context, fullPath, thumbPath string) error {
	logger.L.Debug("generating photo thumbnail", "input", fullPath, "output", thumbPath)

	buffer, err := bimg.Read(fullPath)
	if err != nil {
		return fmt.Errorf("bimg read: %w", err)
	}

	options := bimg.Options{
		Width:         300,
		Height:        0,
		Quality:       85,
		StripMetadata: true,
		Type:          bimg.WEBP,
	}

	if err := ctx.Err(); err != nil {
		return err
	}

	newImage, err := bimg.NewImage(buffer).Process(options)
	if err != nil {
		return fmt.Errorf("bimg process: %w", err)
	}

	if err := bimg.Write(thumbPath, newImage); err != nil {
		return fmt.Errorf("bimg write: %w", err)
	}

	return nil
}

func GeneratePhotoViewerPreview(ctx context.Context, fullPath, previewPath string) error {
	logger.L.Debug("generating photo viewer preview", "input", fullPath, "output", previewPath)

	buffer, err := bimg.Read(fullPath)
	if err != nil {
		return fmt.Errorf("bimg read: %w", err)
	}

	if err := ctx.Err(); err != nil {
		return err
	}

	bimage := bimg.NewImage(buffer)
	metadata, err := bimage.Metadata()
	if err != nil {
		return fmt.Errorf("bimg metadata: %w", err)
	}

	if metadata.Type == "webp" && metadata.Orientation >= 5 && metadata.Orientation <= 8 {
		rotated, err := bimage.Process(bimg.Options{
			Quality:       100,
			StripMetadata: true,
			Type:          bimg.WEBP,
		})
		if err != nil {
			return fmt.Errorf("bimg rotate webp: %w", err)
		}
		if err := ctx.Err(); err != nil {
			return err
		}
		buffer = rotated
		bimage = bimg.NewImage(buffer)
		metadata, err = bimage.Metadata()
		if err != nil {
			return fmt.Errorf("bimg metadata: %w", err)
		}
	}

	width, height := previewDimensions(metadata.Size.Width, metadata.Size.Height, metadata.Orientation, 1920)

	options := bimg.Options{
		Width:         width,
		Height:        height,
		Quality:       80,
		StripMetadata: true,
		Type:          bimg.WEBP,
	}

	newImage, err := bimage.Process(options)
	if err != nil {
		return fmt.Errorf("bimg process: %w", err)
	}

	if err := ctx.Err(); err != nil {
		return err
	}

	dir := filepath.Dir(previewPath)
	tmp, err := os.CreateTemp(dir, ".preview-*.tmp")
	if err != nil {
		return fmt.Errorf("create temp preview: %w", err)
	}
	tmpName := tmp.Name()
	renamed := false
	defer func() {
		if !renamed {
			os.Remove(tmpName)
		}
	}()
	if err := tmp.Close(); err != nil {
		return fmt.Errorf("close temp preview: %w", err)
	}
	if err := bimg.Write(tmpName, newImage); err != nil {
		return fmt.Errorf("bimg write: %w", err)
	}
	if err := os.Chmod(tmpName, 0644); err != nil {
		return fmt.Errorf("chmod temp preview: %w", err)
	}
	if err := os.Rename(tmpName, previewPath); err != nil {
		return fmt.Errorf("rename preview: %w", err)
	}
	renamed = true
	return nil
}

func previewDimensions(width, height, orientation, maxEdge int) (int, int) {
	if orientation >= 5 && orientation <= 8 {
		width, height = height, width
	}
	if width < 1 {
		width = 1
	}
	if height < 1 {
		height = 1
	}
	if width > maxEdge || height > maxEdge {
		scale := math.Min(float64(maxEdge)/float64(width), float64(maxEdge)/float64(height))
		width = int(math.Round(float64(width) * scale))
		height = int(math.Round(float64(height) * scale))
	}
	if width < 1 {
		width = 1
	}
	if height < 1 {
		height = 1
	}
	return width, height
}

func GeneratePhotoPreview(ctx context.Context, fullPath string) ([]byte, error) {
	logger.L.Debug("generating photo preview", "input", fullPath)

	buffer, err := bimg.Read(fullPath)
	if err != nil {
		return nil, fmt.Errorf("bimg read: %w", err)
	}

	if err := ctx.Err(); err != nil {
		return nil, err
	}

	options := bimg.Options{
		Quality:       85,
		StripMetadata: true,
		Type:          bimg.WEBP,
	}

	preview, err := bimg.NewImage(buffer).Process(options)
	if err != nil {
		return nil, fmt.Errorf("bimg process: %w", err)
	}

	if err := ctx.Err(); err != nil {
		return nil, err
	}

	return preview, nil
}

func UpsertThumbnailRecord(hash, filePath string, isVideo bool) {
	if thumbRepo != nil {
		if err := thumbRepo.Upsert(hash, filePath, isVideo); err != nil {
			logger.L.Warn("thumbnail upsert failed", "file", filePath, "err", err)
		}
	}
}
