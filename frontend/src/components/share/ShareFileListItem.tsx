import { useState } from "react";
import { Trash2, Folder, Pencil, Trash2 as TrashIcon, Download, Info, Scissors, Copy, Clipboard, ExternalLink } from "lucide-react";
import { formatBytes, formatLastModified } from "@/utils/utils";
import type { FileInterface } from "@/api/api-file";
import { getFileIcon } from "@/utils/fileIcon";
import { TruncatedText } from "@/components/custom/truncatedText";
import { MobileFileListItem } from "@/components/file-browser/MobileFileListItem";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";

interface ShareFileListItemProps {
  file: FileInterface;
  index: number;
  isSelected: boolean;
  isSelectionMode: boolean;
  useMobileRows: boolean;
  onSelectItem: (file: FileInterface, index: number) => void;
  isHidden: boolean;
  isCut: boolean;
  isRecycleBin: boolean;
  transitioningFolder: string | null;
  handleItemClick: (file: FileInterface, index: number, e: React.MouseEvent) => void;
  handleContextMenu: (event: React.MouseEvent) => void;
  handlePointerDown: (event: React.PointerEvent, file?: FileInterface, index?: number) => void;
  handleItemDoubleClick: (file: FileInterface) => void;
  handleTouchStart: (file: FileInterface, index: number) => void;
  handleTouchEnd: () => void;
  handleTouchMove: () => void;
  onRename: (fileName?: string) => void;
  onDelete: (fileName?: string) => void;
  onDownload: (fileName?: string) => void;
  onProperties: (fileName?: string) => void;
  onCut: () => void;
  onCopy: () => void;
  onPaste: () => void;
  onFileContextMenu: (fileInfo: FileInterface, index: number) => void;
  authority: string;
  mobileAuthority?: string;
  clipboardItemsCount: number;
  clipboardOperation: 'cut' | 'copy' | null;
  clipboardSourceDir?: string;
  currentPath: string;
  selectedItemsSize: number;
  hasSelectedDelete: boolean; // if selectedItems.has('.cloud_delete')
  viewMode?: 'list' | 'grid';
  isSearchOpen?: boolean;
  isCompact?: boolean;
}

export function ShareFileListItem({
  file,
  index,
  isSelected,
  isSelectionMode,
  useMobileRows,
  onSelectItem,
  isHidden,
  isCut,
  isRecycleBin,
  transitioningFolder,
  handleItemClick,
  handleContextMenu,
  handlePointerDown,
  handleItemDoubleClick,
  handleTouchStart,
  handleTouchEnd,
  handleTouchMove,
  onRename,
  onDelete,
  onDownload,
  onProperties,
  onCut,
  onCopy,
  onPaste,
  onFileContextMenu,
  authority,
  mobileAuthority,
  clipboardItemsCount,
  clipboardOperation,
  clipboardSourceDir,
  currentPath,
  selectedItemsSize,
  hasSelectedDelete,
  viewMode = 'list',
  isSearchOpen = false,
  isCompact = false,
}: ShareFileListItemProps) {
  const [imgErrorUrl, setImgErrorUrl] = useState<string | null>(null);
  const isSystemRecycleBin = isRecycleBin && file.name === ".cloud_delete";
  const isProtectedGuestItem = !isRecycleBin && file.name === ".cloud_delete";
  const suppressContextMenu = (event: React.MouseEvent) => {
    event.preventDefault();
    event.stopPropagation();
  };
  const handleRowContextMenu = (event: React.MouseEvent) => {
    if (isProtectedGuestItem) {
      suppressContextMenu(event);
      return;
    }
    handleContextMenu(event);
  };

  const mobileFileContent = (
    <MobileFileListItem
      file={file}
      index={index}
      isSelected={isSelected}
      isSelectionMode={isSelectionMode}
      isHidden={isHidden}
      isCut={isCut}
      isRecycleBin={isRecycleBin}
      allowRecycleBinAlias={isRecycleBin}
      isProtected={isProtectedGuestItem}
      viewMode={viewMode}
      isSearchOpen={isSearchOpen}
      isCompact={isCompact}
      onActivate={(event) => { handleItemClick(file, index, event); }}
      onDoubleClick={isProtectedGuestItem ? undefined : () => { handleItemDoubleClick(file); }}
      onTouchStart={() => { handleTouchStart(file, index); }}
      onTouchEnd={handleTouchEnd}
      onTouchMove={handleTouchMove}
      onSelect={(event) => { event.stopPropagation(); onSelectItem(file, index); }}
      onContextMenu={isProtectedGuestItem ? suppressContextMenu : handleContextMenu}
      onPointerDown={(event) => { handlePointerDown(event, file, index); }}
    />
  );

  const desktopFileContent = viewMode === 'grid' ? (
    <div className="group h-full w-full">
      <div
        id={`file-item-${String(index)}`}
        onClick={(e) => {
          if (isProtectedGuestItem) {
            e.preventDefault();
            e.stopPropagation();
            return;
          }
          handleItemClick(file, index, e);
        }}
        onDoubleClick={() => { if (!isProtectedGuestItem) handleItemDoubleClick(file); }}
        onTouchStart={() => { if (!isProtectedGuestItem) handleTouchStart(file, index); }}
        onTouchEnd={handleTouchEnd}
        onTouchMove={handleTouchMove}
        onTouchCancel={handleTouchEnd}
        onContextMenu={handleRowContextMenu}
        onPointerDown={(e) => { handlePointerDown(e, file, index); }}
        className={`flex flex-col items-center p-3 cursor-pointer rounded-lg transition-all duration-75 ease-out select-none relative w-full h-full border [-webkit-touch-callout:none] [-webkit-tap-highlight-color:transparent] ${
          transitioningFolder === file.name
            ? 'bg-primary/30 border-primary/50'
            : isSelected
              ? 'bg-primary/10 border-primary/30 @media(hover:hover):hover:bg-primary/20'
              : 'bg-card border-transparent @media(hover:hover):hover:bg-muted/50 @media(hover:hover):hover:border-border'
        } ${isCut ? 'opacity-50' : ''}`}
      >
        <div className={`w-full aspect-square flex items-center justify-center mb-3 overflow-hidden rounded-md ${(file.media_type === "photo" || file.media_type === "video") && imgErrorUrl !== file.url ? 'bg-transparent' : 'bg-muted/20'} ${isHidden ? 'opacity-60' : ''}`}>
          {file.type === "dir" ? (
            isSystemRecycleBin ? (
              <Trash2 className="h-16 w-16 text-primary" />
            ) : (
              <Folder className="h-16 w-16 text-primary fill-primary/20" />
            )
          ) : (
            (file.media_type === "photo" || file.media_type === "video") && imgErrorUrl !== file.url ? (
              <img
                src={file.media_type === "photo" ? file.url.replace('/photo/play/', '/photo/thumbnail/') : file.url.replace('/video/play/', '/video/thumbnail/')}
                loading="lazy"
                decoding="async"
                alt={file.name}
                className="object-contain w-full h-full transition-opacity duration-300"
                onLoad={(e) => { e.currentTarget.style.opacity = '1'; }}
                style={{ opacity: 0 }}
                onError={() => { setImgErrorUrl(file.url); }}
              />
            ) : (
              <div className="[&>svg]:w-16 [&>svg]:h-16">
                {getFileIcon(file)}
              </div>
            )
          )}
        </div>

        <div className={`w-full flex flex-col items-center text-center ${isHidden ? 'opacity-60' : ''}`}>
          <div className="flex items-center justify-center space-x-1 w-full px-1 relative">
            <TruncatedText className="text-sm font-medium text-foreground w-full" text={isSystemRecycleBin ? "Recycle Bin" : file.name} />
          </div>
          {file.type !== "dir" && (
            <div className="text-xs text-muted-foreground mt-1 opacity-80">
              {formatBytes(file.size)}
            </div>
          )}
        </div>

      </div>
    </div>
  ) : (
    <div className="group">
      <div
        id={`file-item-${String(index)}`}
        onClick={(e) => {
          if (isProtectedGuestItem) {
            e.preventDefault();
            e.stopPropagation();
            return;
          }
          handleItemClick(file, index, e);
        }}
        onDoubleClick={() => { if (!isProtectedGuestItem) handleItemDoubleClick(file); }}
        onTouchStart={() => { if (!isProtectedGuestItem) handleTouchStart(file, index); }}
        onTouchEnd={handleTouchEnd}
        onTouchMove={handleTouchMove}
        onTouchCancel={handleTouchEnd}
        onContextMenu={handleRowContextMenu}
        onPointerDown={(e) => { handlePointerDown(e, file, index); }}
        className={`flex items-center pl-4 pr-1 md:pl-1 md:pr-3 py-2 md:py-3 cursor-pointer rounded-md transition-all duration-75 ease-out select-none min-h-[64px] md:min-h-[44px] [-webkit-touch-callout:none] [-webkit-tap-highlight-color:transparent] ${
          transitioningFolder === file.name
            ? 'bg-primary/30'
            : isSelected
              ? 'bg-primary/10 @media(hover:hover):hover:bg-primary/20'
              : 'bg-transparent @media(hover:hover):hover:bg-muted/50'
        } ${isCut ? 'opacity-50' : ''}`}
      >
        {/* NAME */}
        <div className={`flex-1 flex items-center space-x-3 min-w-0 pr-2 md:pr-4 ${isHidden ? 'opacity-60' : ''}`}>
          {file.type === "dir" ? (
            <>
              {isSystemRecycleBin ? (
                <Trash2 className="h-10 w-10 md:h-8 md:w-8 shrink-0 text-primary" />
              ) : (
                <Folder className="h-10 w-10 md:h-8 md:w-8 shrink-0 text-primary fill-primary/20" />
              )}
              <div className="flex flex-col pl-1 min-w-0 w-full text-left">
                <TruncatedText className="font-medium text-foreground" text={isSystemRecycleBin ? "Recycle Bin" : file.name} />
                <TruncatedText className="text-xs mt-0.5 lg:hidden text-muted-foreground" text={formatLastModified(file.modified)} />
              </div>
            </>
          ) : (
            <>
              {(file.media_type === "photo" || file.media_type === "video") && imgErrorUrl !== file.url ? (
                <div className="h-10 w-10 md:h-8 md:w-8 shrink-0 rounded overflow-hidden bg-transparent flex items-center justify-center relative">
                  <img
                    src={file.media_type === "photo" ? file.url.replace('/photo/play/', '/photo/thumbnail/') : file.url.replace('/video/play/', '/video/thumbnail/')}
                    loading="lazy"
                    decoding="async"
                    alt={file.name}
                    className="object-contain w-full h-full transition-opacity duration-300"
                    onLoad={(e) => { e.currentTarget.style.opacity = '1'; }}
                    style={{ opacity: 0 }}
                    onError={() => { setImgErrorUrl(file.url); }}
                  />
                </div>
              ) : (
                getFileIcon(file)
              )}
              <div className="flex flex-col pl-1 min-w-0 w-full text-left">
                <TruncatedText className="text-foreground" text={file.name} />
                <TruncatedText className="text-xs mt-0.5 lg:hidden text-muted-foreground" text={`${formatBytes(file.size)} • ${formatLastModified(file.modified)}`} />
              </div>
            </>
          )}
        </div>

        {/* SIZE (desktop only) */}
        <div className={`w-24 md:w-32 hidden lg:block text-right text-sm text-muted-foreground ${isHidden ? 'opacity-60' : ''}`}>
          {file.type === "dir" ? "--" : formatBytes(file.size)}
        </div>

        {/* LAST MODIFIED (desktop only) */}
        <div className={`w-32 md:w-48 hidden lg:block text-right text-sm text-muted-foreground ${isHidden ? 'opacity-60' : ''}`}>
          {formatLastModified(file.modified)}
        </div>

        {/* ACTIONS (mobile only) */}
      </div>
    </div>
  );

  const itemAuthority = useMobileRows ? (mobileAuthority ?? authority) : authority;
  const fileContent = useMobileRows ? mobileFileContent : desktopFileContent;

  if (isProtectedGuestItem) {
    return (
      <div key={file.name}>
        {fileContent}
      </div>
    );
  }

  const canOpen = file.type === "dir" || ["video", "photo", "music", "text_documents", "pdf"].includes(file.media_type ?? "");

  return (
    <ContextMenu key={file.name} onOpenChange={(open) => {
      if (open) {
        onFileContextMenu(file, index);
      }
    }}>
      <ContextMenuTrigger asChild>
        <div key={file.name} className={viewMode === 'grid' && !useMobileRows ? 'h-full w-full' : undefined}>
          {fileContent}
        </div>
      </ContextMenuTrigger>
      <ContextMenuContent className="w-64">
        {canOpen && (
          <>
            <ContextMenuItem onClick={(e) => { e.stopPropagation(); handleItemDoubleClick(file); }} disabled={selectedItemsSize > 1 || hasSelectedDelete}>
              <ExternalLink className="mr-2 h-4 w-4" />
              Open
            </ContextMenuItem>
            <ContextMenuSeparator />
          </>
        )}
        {itemAuthority === 'modify' && (
          <>
            <ContextMenuItem onClick={(e) => { e.stopPropagation(); onCut(); }} disabled={selectedItemsSize === 0 || isRecycleBin || hasSelectedDelete}>
              <Scissors className="mr-2 h-4 w-4" />
              Cut
            </ContextMenuItem>
            <ContextMenuItem onClick={(e) => { e.stopPropagation(); onCopy(); }} disabled={selectedItemsSize === 0 || isRecycleBin || hasSelectedDelete}>
              <Copy className="mr-2 h-4 w-4" />
              Copy
            </ContextMenuItem>
            <ContextMenuItem 
              onClick={(e) => { e.stopPropagation(); onPaste(); }} 
              disabled={clipboardItemsCount === 0 || (clipboardOperation === 'cut' && clipboardSourceDir === currentPath) || isRecycleBin}
            >
              <Clipboard className="mr-2 h-4 w-4" />
              Paste
            </ContextMenuItem>
          </>
        )}
        {itemAuthority === 'modify' && selectedItemsSize <= 1 && (
          <ContextMenuItem onClick={(e) => { e.stopPropagation(); onRename(); }} disabled={selectedItemsSize !== 1 || isRecycleBin || hasSelectedDelete}>
            <Pencil className="mr-2 h-4 w-4" />
            Rename
          </ContextMenuItem>
        )}
        {itemAuthority === 'modify' && (
          <ContextMenuItem onClick={(e) => { e.stopPropagation(); onDelete(); }} disabled={selectedItemsSize === 0 || hasSelectedDelete} className="text-red-600 focus:bg-red-50 focus:text-red-600 dark:focus:bg-red-950/30">
            <TrashIcon className="mr-2 h-4 w-4" />
            Delete
          </ContextMenuItem>
        )}
        {itemAuthority === 'modify' && <ContextMenuSeparator />}
        <ContextMenuItem onClick={(e) => { e.stopPropagation(); onDownload(selectedItemsSize === 1 ? file.name : undefined); }} disabled={selectedItemsSize === 0 || isRecycleBin || hasSelectedDelete}>
          <Download className="mr-2 h-4 w-4" />
          {selectedItemsSize > 1 ? "Download selected" : file.type === "dir" ? "Download All" : "Download"}
        </ContextMenuItem>
        <ContextMenuSeparator />
        <ContextMenuItem onClick={(e) => { e.stopPropagation(); onProperties(selectedItemsSize > 1 ? undefined : file.name); }} disabled={selectedItemsSize === 0}>
          <Info className="mr-2 h-4 w-4" />
          Info
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  );
}
