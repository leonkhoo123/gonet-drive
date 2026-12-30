import { useState } from "react";
import { AlertTriangle, Folder, Pin, Trash2, Users } from "lucide-react";
import type { FileInterface } from "@/api/api-file";
import { TruncatedText } from "@/components/custom/truncatedText";
import { cn } from "@/lib/utils";
import { getFileIcon } from "@/utils/fileIcon";
import { formatBytes, formatLastModified } from "@/utils/utils";
import { MobileFileSelectionIndicator } from "./MobileFileSelectionIndicator";
import { formatFolderItemCount } from "./paths";

export interface MobileFileListItemProps {
  file: FileInterface;
  index: number;
  isSelected: boolean;
  isSelectionMode: boolean;
  isHidden: boolean;
  isCut: boolean;
  isRecycleBin: boolean;
  viewMode: "list" | "grid";
  isSearchOpen?: boolean;
  isCompact?: boolean;
  isPinned?: boolean;
  allowRecycleBinAlias?: boolean;
  isProtected?: boolean;
  onActivate: (event: React.MouseEvent<HTMLDivElement>) => void;
  onDoubleClick?: () => void;
  onTouchStart: () => void;
  onTouchEnd: () => void;
  onTouchMove: () => void;
  onSelect: (event: React.MouseEvent<HTMLButtonElement>) => void;
  onContextMenu?: (event: React.MouseEvent<HTMLElement>) => void;
  onPointerDown?: (event: React.PointerEvent<HTMLElement>) => void;
}

function getFolderItemCount(file: FileInterface): number | undefined {
  const count = file.item_count;
  return typeof count === "number" && Number.isInteger(count) && count >= 0
    ? count
    : undefined;
}

function FilePreview({
  file,
  isHidden,
  viewMode,
  allowRecycleBinAlias,
}: Pick<MobileFileListItemProps, "file" | "isHidden" | "viewMode" | "allowRecycleBinAlias">) {
  const [failedThumbnailUrl, setFailedThumbnailUrl] = useState<string | null>(null);
  const isSystemRecycleBin = allowRecycleBinAlias && file.name === ".cloud_delete";
  const isFolder = file.type === "dir";
  const hasThumbnail =
    !isFolder &&
    (file.media_type === "photo" || file.media_type === "video") &&
    file.url.trim() !== "" &&
    failedThumbnailUrl !== file.url;
  const thumbnailUrl =
    file.media_type === "photo"
      ? file.url.replace("/photo/play/", "/photo/thumbnail/")
      : file.url.replace("/video/play/", "/video/thumbnail/");

  return (
    <div
      aria-hidden={!hasThumbnail}
      className={cn(
        "flex shrink-0 items-center justify-center overflow-hidden rounded-lg",
        viewMode === "list" ? "size-12 bg-transparent" : "aspect-square w-full bg-muted/60",
        isHidden && "opacity-60",
      )}
    >
      {hasThumbnail ? (
        <img
          src={thumbnailUrl}
          alt={isSystemRecycleBin ? "Recycle Bin" : file.name}
          loading="lazy"
          decoding="async"
          className={cn(
            "h-full w-full",
            viewMode === "grid" ? "object-contain" : "object-cover",
          )}
          onError={() => { setFailedThumbnailUrl(file.url); }}
        />
      ) : isFolder ? (
        isSystemRecycleBin ? (
          <Trash2
            className={cn(
              "text-primary",
              viewMode === "list" ? "size-10" : "size-20",
            )}
          />
        ) : (
          <Folder
            className={cn(
              "text-primary fill-primary/15",
              viewMode === "list" ? "size-10" : "size-20",
            )}
          />
        )
      ) : (
        <div
          className={cn(
            "flex items-center justify-center",
            // Override the desktop sizes supplied by the shared icon helper.
            viewMode === "list" ? "[&_svg]:size-10!" : "[&_svg]:size-20!",
          )}
        >
          {getFileIcon(file)}
        </div>
      )}
    </div>
  );
}

interface FileIndicatorsProps {
  file: FileInterface;
  isPinned: boolean;
  includeShared?: boolean;
  includeCorrupt?: boolean;
  includePinned?: boolean;
  sharedVariant?: "inline" | "badge";
  className?: string;
}

function FileIndicators({
  file,
  isPinned,
  includeShared = true,
  includeCorrupt = true,
  includePinned = true,
  sharedVariant = "inline",
  className,
}: FileIndicatorsProps) {
  const isCorruptVideo = file.media_type === "video" && file.integrity_status === "corrupt";
  const hasShared = includeShared && file.isShared;
  const hasCorrupt = includeCorrupt && isCorruptVideo;
  const hasPinned = includePinned && isPinned;

  if (!hasShared && !hasCorrupt && !hasPinned) return null;

  return (
    <span className={cn("inline-flex shrink-0 items-center gap-1.5", className)}>
      {hasShared && (
        <span
          role="img"
          aria-label="Shared"
          title="Shared"
          className={cn(
            "inline-flex items-center justify-center",
            sharedVariant === "badge"
              ? "size-7 rounded-full border border-border bg-background/95 shadow-xs"
              : "text-muted-foreground",
          )}
        >
          <Users className="size-4" aria-hidden="true" />
        </span>
      )}
      {hasCorrupt && (
        <span role="img" aria-label="Corrupt video" title="Corrupt video" className="text-destructive">
          <AlertTriangle className="size-4" aria-hidden="true" />
        </span>
      )}
      {hasPinned && (
        <span role="img" aria-label="Pinned folder" title="Pinned folder" className="text-primary">
          <Pin className="size-4" aria-hidden="true" />
        </span>
      )}
    </span>
  );
}

function FileMetadata({ file }: { file: FileInterface }) {
  const isFolder = file.type === "dir";
  const itemCount = isFolder ? getFolderItemCount(file) : undefined;
  const detail = isFolder ? formatFolderItemCount(itemCount) : formatBytes(file.size);
  const countUnavailable = isFolder && itemCount === undefined;
  const modified = formatLastModified(file.modified);

  return (
    <div className="mt-1.5 flex w-full min-w-0 items-center justify-between gap-2 text-sm leading-5 text-muted-foreground">
      <TruncatedText
        text={modified}
        title={modified}
        className="min-w-0 flex-1 text-left"
      />
      <TruncatedText
        text={detail}
        title={countUnavailable ? "Folder item count is unavailable" : detail}
        aria-label={countUnavailable ? "Folder item count is unavailable" : undefined}
        className="shrink-0 whitespace-nowrap text-right"
      />
    </div>
  );
}

export function MobileFileListItem({
  file,
  index,
  isSelected,
  isSelectionMode,
  isHidden,
  isCut,
  isRecycleBin,
  viewMode,
  isSearchOpen = false,
  isCompact = false,
  isPinned = false,
  allowRecycleBinAlias = true,
  isProtected = false,
  onActivate,
  onDoubleClick,
  onTouchStart,
  onTouchEnd,
  onTouchMove,
  onSelect,
  onContextMenu,
  onPointerDown,
}: MobileFileListItemProps) {
  const isFolder = file.type === "dir";
  const isGrid = viewMode === "grid";
  const isSystemRecycleBin = allowRecycleBinAlias && !isProtected && file.name === ".cloud_delete";
  const displayName = isSystemRecycleBin ? "Recycle Bin" : file.name;
  const activationLabel = isProtected
    ? `Protected item ${displayName}, unavailable`
    : isSelectionMode
      ? `Activate ${isFolder ? "folder" : "file"} ${displayName}`
      : `Open ${isFolder ? "folder" : "file"} ${displayName}`;
  const indicators = <FileIndicators file={file} isPinned={isPinned} />;
  const filename = (
    <TruncatedText
      text={displayName}
      className="min-w-0 flex-1 text-base font-normal leading-6 text-foreground"
    />
  );

  return (
    <div
      className="relative w-full min-w-0 max-w-full"
      onContextMenu={onContextMenu}
      onPointerDown={onPointerDown}
    >
      {/* Normal rows stay clean. Selection controls appear only in selection mode. */}
      {isSelectionMode && !isProtected && (
        <MobileFileSelectionIndicator
          fileName={displayName}
          isSelected={isSelected}
          isSelectionMode={isSelectionMode}
          viewMode={viewMode}
          onSelect={onSelect}
        />
      )}
      <div
        id={`file-item-${String(index)}`}
        role="button"
        tabIndex={isProtected ? -1 : 0}
        aria-label={`${activationLabel}${isHidden ? ", hidden" : ""}${isCut ? ", cut" : ""}${isRecycleBin && isSystemRecycleBin ? ", in Recycle Bin" : ""}`}
        data-selected={isSelected}
        data-selection-mode={isSelectionMode}
        aria-disabled={isProtected || undefined}
        onClick={(event) => {
          if (isProtected) {
            event.preventDefault();
            event.stopPropagation();
            return;
          }
          onActivate(event);
        }}
        onDoubleClick={isProtected ? undefined : onDoubleClick}
        onTouchStart={() => { if (!isProtected) onTouchStart(); }}
        onTouchEnd={onTouchEnd}
        onTouchMove={onTouchMove}
        onTouchCancel={onTouchEnd}
        onKeyDown={(event) => {
          if (
            event.target !== event.currentTarget ||
            (event.key !== "Enter" && event.key !== " ")
          ) return;
          if (isProtected) {
            event.preventDefault();
            return;
          }
          event.preventDefault();
          event.currentTarget.click();
        }}
        className={cn(
          "relative w-full min-w-0 max-w-full cursor-pointer touch-manipulation select-none text-left transition-colors [-webkit-tap-highlight-color:transparent] [-webkit-touch-callout:none] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring motion-reduce:transition-none",
          isGrid
            ? "flex flex-col overflow-hidden rounded-lg p-3"
            : cn(
                "flex min-h-[68px] items-center py-2 pr-4",
                isSelectionMode ? "pl-12" : "pl-3",
                // Tighten the gap between the sort row and the first list item
                // while keeping the following row rhythm unchanged. On mobile,
                // search has its own bottom spacing, so keep the normal row
                // padding there. Compact mode searches from the fixed-height
                // desktop header, so keep tightening to avoid shifting rows.
                index === 0 && (!isSearchOpen || isCompact) && "min-h-[62px] pt-0",
                // Bottom divider starts after the preview area, like a row bottom border.
                "after:pointer-events-none after:absolute after:bottom-0 after:right-4 after:h-px after:content-['']",
                isSelectionMode ? "after:left-[6.75rem]" : "after:left-[4.5rem]",
                isSelected ? "after:bg-transparent" : "after:bg-border/50",
              ),
          "border border-transparent bg-transparent text-foreground @media(hover:hover):hover:bg-muted/30",
          isCut && "opacity-50",
        )}
      >
        {isGrid ? (
          <>
            <FileIndicators
              file={file}
              isPinned={false}
              includeCorrupt={false}
              includePinned={false}
              sharedVariant="badge"
              className={cn(
                "absolute top-3 z-10",
                isSelectionMode ? "left-2" : "right-2",
              )}
            />
            <div className="w-full min-w-0" data-file-preview-wrapper>
              <FilePreview file={file} isHidden={isHidden} viewMode={viewMode} allowRecycleBinAlias={allowRecycleBinAlias} />
            </div>
            <div className={cn("mt-2 flex w-full min-w-0 items-center gap-1.5", isHidden && "opacity-60")}>
              {filename}
              <FileIndicators file={file} isPinned={isPinned} includeShared={false} />
            </div>
            <div className={isHidden ? "opacity-60" : undefined}>
              <FileMetadata file={file} />
            </div>
          </>
        ) : (
          <div className="flex min-w-0 flex-1 items-center gap-3">
            <FilePreview file={file} isHidden={isHidden} viewMode={viewMode} allowRecycleBinAlias={allowRecycleBinAlias} />
            <div className={cn(
              "flex min-w-0 flex-1 flex-col justify-center py-0.5",
              isHidden && "opacity-60",
            )}>
              <div className="flex w-full min-w-0 items-center gap-1.5">
                {filename}
                {indicators}
              </div>
              <FileMetadata file={file} />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
