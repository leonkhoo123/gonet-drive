import { Folder, UploadCloud, ArrowUp, ArrowDown, Search } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import type { ItemsResponse, FileInterface } from "@/api/api-file";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
} from "@/components/ui/dropdown-menu";
import { Clipboard, Info } from "lucide-react";
import { useState, useEffect, useRef, useCallback, useMemo } from "react";
import { useFileDragAndDrop } from "@/hooks/useFileManager/useFileDragAndDrop";
import { useFileInteraction, type InputModality } from "@/hooks/useFileManager/useFileInteraction";
import { FileListItem } from "./FileListItem";
import { useVirtualizer } from "@tanstack/react-virtual";
import { usePreferences } from "@/context/PreferencesContext";
import { LongPressPreviewModal } from "@/components/custom/LongPressPreviewModal";
import FileSearchBar from "./FileSearchBar";
import { useViewportLayout } from "@/hooks/useViewportLayout";
import { joinFilePath } from "@/components/file-browser/paths";

interface HomeFileListProps {
  isLoading: boolean;
  error: boolean;
  items?: ItemsResponse;
  selectedItems: Set<string>;
  isSelectionMode: boolean;
  onSelectItem: (file: FileInterface, index: number) => void;
  scrollElement: HTMLDivElement | null;
  setScrollElement: React.Dispatch<React.SetStateAction<HTMLDivElement | null>>;
  mobileChromeHeight: number;
  onRefresh: () => void;
  onFileClick: (fileInfo: FileInterface, index: number, event: React.MouseEvent, modality: InputModality) => void;
  onFileDoubleClick: (fileInfo: FileInterface) => void;
  onFileContextMenu: (fileInfo: FileInterface, index: number) => void;
  onCut: () => void;
  onCopy: () => void;
  onRename: (fileName?: string) => void;
  onDelete: (fileName?: string) => void;
  onPaste: () => void;
  onProperties: (fileName?: string, isCurrentDir?: boolean) => void;
  onShare?: (fileName?: string, isCurrentDir?: boolean, isFile?: boolean) => void;
  onDownload: (fileName?: string) => void;
  onCreateFolder: () => void;
  clipboardItems: string[];
  clipboardItemsCount: number;
  clipboardOperation: 'cut' | 'copy' | null;
  clipboardSourceDir?: string;
  currentPath: string;
  onUploadDrop: (files: File[], targetPath: string) => void;
  onBack: () => void;
  sortField?: 'name' | 'size' | 'modified' | null;
  setSortField?: (field: 'name' | 'size' | 'modified' | null) => void;
  sortOrder?: 'asc' | 'desc';
  setSortOrder?: (order: 'asc' | 'desc') => void;
  onSortChange?: (field: 'name' | 'size' | 'modified') => void;
  pinnedPaths?: Set<string>;
  onPinFolder?: (path: string) => void;
  onUnpinFolder?: (path: string) => void;
  searchQuery: string;
  searchCaseSensitive: boolean;
  isSearchOpen: boolean;
  onSearchClose: () => void;
  onSearchQueryChange: (value: string) => void;
  onToggleSearchCaseSensitive: () => void;
}

import { Skeleton } from "@/components/ui/skeleton";

const FileListSkeleton = ({ viewMode, useMobileRows }: { viewMode: 'list' | 'grid'; useMobileRows: boolean }) => {
  const fadeOpacities = ['', 'opacity-70', 'opacity-40', 'opacity-20'];
  const skeletonKeys = useMemo(() => Array.from({ length: 8 }, () => crypto.randomUUID()), []);

  if (viewMode === 'grid') {
    return (
      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 2xl:grid-cols-8 gap-3 p-3 pb-0 md:gap-4 md:p-4 md:pb-0">
        {Array.from({ length: 8 }).map((_, i) => (
          <div
            key={skeletonKeys[i]}            className={`flex flex-col items-center p-3 rounded-lg border border-transparent ${i >= 5 ? fadeOpacities[i - 5] : ''}`}
          >
            <Skeleton className="w-full aspect-square rounded-md mb-3" />
            <Skeleton className={`h-4 rounded mb-1.5 ${i % 3 === 0 ? 'w-[70%]' : i % 2 === 0 ? 'w-[85%]' : 'w-[60%]'}`} />
            <Skeleton className={`h-3 rounded ${i % 2 === 0 ? 'w-[40%]' : 'w-[50%]'}`} />
          </div>
        ))}
      </div>
    );
  }

  // List mode skeleton
  return (
    <div className="w-full flex flex-col pt-1">
      {Array.from({ length: 8 }).map((_, i) => (
        <div
          key={skeletonKeys[i]}
          className={`flex items-center py-2 min-h-[64px] mb-1 ${useMobileRows ? 'pl-4 pr-1' : 'pl-4 pr-1 md:pl-1 md:pr-3 md:py-3 md:min-h-[44px]'} ${i >= 5 ? fadeOpacities[i - 5] : ''}`}
        >
          <div className={`flex-1 flex items-center space-x-3 min-w-0 ${useMobileRows ? 'pr-2' : 'pr-2 md:pr-4'}`}>
            <Skeleton className={`shrink-0 ${useMobileRows ? 'h-10 w-10' : 'h-10 w-10 md:h-8 md:w-8'}`} />
            <div className="flex flex-col pl-1 min-w-0 w-full space-y-1.5">
              <Skeleton className={`h-4 rounded ${i % 3 === 0 ? 'w-[40%]' : i % 2 === 0 ? 'w-[60%]' : 'w-[50%]'}`} />
              <Skeleton className={`h-3 rounded ${useMobileRows ? '' : 'lg:hidden'} ${i % 2 === 0 ? 'w-[30%]' : 'w-[40%]'}`} />
            </div>
          </div>

          {!useMobileRows && (
            <>
              <div className="w-24 md:w-32 hidden lg:flex justify-end">
                <Skeleton className="h-4 w-12 rounded" />
              </div>

              <div className="w-32 md:w-48 hidden lg:flex justify-end">
                <Skeleton className="h-4 w-24 rounded" />
              </div>
            </>
          )}
        </div>
      ))}
    </div>
  );
};

export default function HomeFileList({
  isLoading,
  error,
  items,
  selectedItems,
  isSelectionMode,
  onSelectItem,
  scrollElement,
  setScrollElement,
  mobileChromeHeight,
  onRefresh,
  onFileClick,
  onFileDoubleClick,
  onFileContextMenu,
  onCut,
  onCopy,
  onRename,
  onDelete,
  onPaste,
  onProperties,
  onShare,
  onDownload,
  onCreateFolder,
  clipboardItems,
  clipboardItemsCount,
  clipboardOperation,
  clipboardSourceDir,
  currentPath,
  onUploadDrop,
  onBack,
  sortField,
  setSortField,
  sortOrder,
  setSortOrder,
  onSortChange,
  pinnedPaths,
  onPinFolder,
  onUnpinFolder,
  searchQuery,
  searchCaseSensitive,
  isSearchOpen,
  onSearchClose,
  onSearchQueryChange,
  onToggleSearchCaseSensitive,
}: HomeFileListProps) {
  const isSearchActive = searchQuery !== "";
  const { isMobile, isDesktop, isCompact, useMobileRows } = useViewportLayout();
  const { viewMode } = usePreferences();
  // Swipe-to-go-back state
  const [swipeDir, setSwipeDir] = useState<'left' | 'right' | null>(null);
  const touchStartX = useRef(0);
  const touchStartY = useRef(0);

  const isRecycleBin = currentPath === '/.cloud_delete' || currentPath.startsWith('/.cloud_delete/');

  // Long-press preview state (mobile selection mode)
  const [previewFile, setPreviewFile] = useState<FileInterface | null>(null);

  const handleLongPressPreview = useCallback((file: FileInterface) => {
    if (file.media_type === "photo" || file.media_type === "video") {
      setPreviewFile(file);
    } else {
      toast.info(`Cannot preview this file type`, {
        description: `Long-press preview is only available for photos and videos.`,
      });
    }
  }, []);

  const {
    isDragging,
    handleDragEnter,
    handleDragLeave,
    handleDragOver,
    handleDrop,
  } = useFileDragAndDrop(currentPath, isRecycleBin, onUploadDrop);

  const {
    handleTouchStart,
    handleTouchEnd,
    handleTouchMove,
    handleItemClick,
    handleItemDoubleClick,
    handleContextMenu,
    handlePointerDown,
    transitioningFolder,
    setTransitioningFolder,
  } = useFileInteraction({
    onFileClick,
    onFileDoubleClick,
    onFileContextMenu,
    selectedItems,
    isSelectionMode,
    onLongPressPreview: handleLongPressPreview,
  });

  useEffect(() => {
    if (!items) {
      setTransitioningFolder(null); // Reset transition state when navigating
    }
  }, [items, setTransitioningFolder]);

  const displayItems = items;
  const needsMobileTopSpacer = viewMode === 'grid' || !displayItems?.items || displayItems.items.length === 0;
  const matchingCount = displayItems?.items?.length ?? 0;
  const totalCount = displayItems?.count ?? (displayItems?.folder_count ?? 0) + (displayItems?.file_count ?? 0);
  const footerText = isSearchActive
    ? `${String(matchingCount)} matching of ${String(totalCount)} item(s)`
    : displayItems?.folder_count !== undefined
      ? `${String(displayItems.folder_count)} folder(s), ${String(displayItems.file_count)} file(s), total ${String(displayItems.count)} item(s)`
      : `total ${String(matchingCount)} item(s)`;
  const footer = !displayItems ? null : isDesktop ? (
    <div className="flex items-center justify-center text-sm text-muted-foreground min-h-[44px] border-t md:mt-2 border-border/50 [-webkit-touch-callout:none] [-webkit-tap-highlight-color:transparent]">
      <span>{footerText}</span>
    </div>
  ) : (
    <div data-file-list-footer-spacer className="min-h-[44px] md:mt-2" aria-hidden="true" />
  );

  useEffect(() => {
    if (scrollElement) {
      scrollElement.scrollTop = 0;
    }
  }, [currentPath, scrollElement, searchQuery]);

  // Swipe-to-go-back: touch handlers on the scroll container
  const MIN_SWIPE_DISTANCE = 80;
  const handleSwipeStart = useCallback((e: React.TouchEvent) => {
    if (isSelectionMode || currentPath === '/') return;
    if (e.touches.length !== 1) return;
    touchStartX.current = e.touches[0].clientX;
    touchStartY.current = e.touches[0].clientY;
    setSwipeDir(null);
  }, [isSelectionMode, currentPath]);
  const handleSwipeMove = useCallback((e: React.TouchEvent) => {
    if (isSelectionMode || currentPath === '/') return;
    if (e.touches.length !== 1) return;
    const dx = e.touches[0].clientX - touchStartX.current;
    const dy = e.touches[0].clientY - touchStartY.current;
    if (Math.abs(dx) > Math.abs(dy) && Math.abs(dx) > 45) {
      setSwipeDir(dx > 0 ? 'right' : 'left');
    }
  }, [isSelectionMode, currentPath]);
  const handleSwipeEnd = useCallback((e: React.TouchEvent) => {
    const endX = e.changedTouches[0].clientX;
    const dx = touchStartX.current > 0 ? endX - touchStartX.current : 0;
    if (swipeDir === 'right' && dx > MIN_SWIPE_DISTANCE && currentPath !== '/') {
      // Let slide-out animation play, then navigate and reset together.
      // Clear swipeDir before onBack so new content doesn't get
      // animate-slide-out-right → blank screen.
      setTimeout(() => {
        setSwipeDir(null);
        onBack();
      }, 300);
      touchStartX.current = 0;
      touchStartY.current = 0;
      return;
    }
    setSwipeDir(null);
    touchStartX.current = 0;
    touchStartY.current = 0;
  }, [swipeDir, currentPath, onBack]);

  const rowVirtualizer = useVirtualizer({
    count: displayItems?.items?.length ?? 0,
    getScrollElement: () => scrollElement,
    estimateSize: () => useMobileRows ? 72 : 48,
    // List items are absolutely positioned inside a virtual wrapper that starts at
    // the top of the scroller. paddingStart supplies the mobile chrome offset
    // once, without adding a second in-flow spacer to virtualized list mode.
    paddingStart: isMobile && viewMode === 'list' ? (mobileChromeHeight || 144) : 0,
    overscan: 5,
  });

  const fileListContainer = (
    <div
      ref={setScrollElement}
      data-file-list-scroller
      onContextMenu={handleContextMenu}
      onPointerDown={handlePointerDown}
      onTouchStart={handleSwipeStart}
      onTouchMove={handleSwipeMove}
      onTouchEnd={handleSwipeEnd}
      className="flex-1 min-h-0 relative overflow-y-scroll overscroll-y-none p-0 md:p-3 scrollbar-thumb-rounded-full scrollbar-track-rounded-full scrollbar scrollbar-thumb-black/20 dark:scrollbar-thumb-white/20 scrollbar-track-transparent"
    >
      {/* Error Overlay */}
      {error && (
        <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-background/80">
          <p className="text-red-500 mb-2">Failed to load directory.</p>
          <Button variant="outline" size="sm" onClick={onRefresh}>Try Again</Button>
        </div>
      )}

      {/* Loading Overlay - shown on top of dimmed content to indicate refresh in progress */}
      {isLoading && !error && (
        <div className="absolute inset-0 z-10 pointer-events-none p-0 md:p-3">
          <div className="bg-background/50 rounded-lg">
            <div className="md:hidden" style={{ height: mobileChromeHeight || 144 }} aria-hidden="true" />
            <FileListSkeleton viewMode={viewMode} useMobileRows={useMobileRows} />
          </div>
        </div>
      )}

      {/* Content Layer - always visible underneath, dimmed during loading */}
      <div className={`min-h-full transition-opacity duration-300 ${isLoading ? 'opacity-40 pointer-events-none' : ''} ${swipeDir === 'right' ? 'animate-slide-out-right' : ''}`}>
        {/* Grid and empty/loading states need an in-flow chrome spacer. The
            virtualized list uses paddingStart instead, avoiding a double offset. */}
        {needsMobileTopSpacer && (
          <div className="md:hidden" style={{ height: mobileChromeHeight || 144 }} aria-hidden="true" />
        )}
        {isLoading && !displayItems?.items ? null : !displayItems?.items || displayItems.items.length === 0 ? (
          <>
            {isSearchActive ? (
              <div className="flex flex-col items-center justify-center h-full text-muted-foreground min-h-[50vh] opacity-60">
                <Search className="h-16 w-16 mb-4 opacity-20" />
                <p>No items match &ldquo;{searchQuery}&rdquo;.</p>
              </div>
            ) : (
              <div className={`flex flex-col items-center justify-center h-full text-muted-foreground min-h-[50vh] transition-opacity duration-300 ${isLoading ? 'opacity-30 pointer-events-none' : 'opacity-60'}`}>
                <Folder className="h-16 w-16 mb-4 opacity-20" />
                <p>This folder is empty.</p>
              </div>
            )}
            {footer}
          </>
        ) : (
            <div className={`transition-opacity duration-300 ${isLoading ? 'opacity-50 pointer-events-none' : ''}`}>
              {viewMode === 'grid' ? (
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 2xl:grid-cols-8 gap-3 p-3 pb-0 md:gap-4 md:p-4 md:pb-0">
                  {displayItems.items.map((file, index) => {
                    const isSelected = selectedItems.has(file.name);
                    const isHidden = file.name.startsWith('.');
                    const filePath = joinFilePath(currentPath, file.name);
                    const isCut = clipboardOperation === 'cut' && clipboardItems.includes(filePath);

                    return (
                      <FileListItem
                        key={file.name}
                        file={file}
                        index={index}
                        isSelected={isSelected}
                        isSelectionMode={isSelectionMode}
                        useMobileRows={useMobileRows}
                        onSelectItem={onSelectItem}
                        isHidden={isHidden}
                        isCut={isCut}
                        isRecycleBin={isRecycleBin}
                        transitioningFolder={transitioningFolder}
                        handleItemClick={handleItemClick}
                        handleContextMenu={handleContextMenu}
                        handlePointerDown={handlePointerDown}
                        handleItemDoubleClick={handleItemDoubleClick}
                        handleTouchStart={handleTouchStart}
                        handleTouchEnd={handleTouchEnd}
                        handleTouchMove={handleTouchMove}
                        onRename={onRename}
                        onDelete={onDelete}
                        onDownload={onDownload}
                        onProperties={onProperties}
                        onShare={onShare}
                        onCut={onCut}
                        onCopy={onCopy}
                        onPaste={onPaste}
                        onFileContextMenu={onFileContextMenu}
                        clipboardItemsCount={clipboardItemsCount}
                        clipboardOperation={clipboardOperation}
                        clipboardSourceDir={clipboardSourceDir}
                        currentPath={currentPath}
                        selectedItemsSize={selectedItems.size}
                        hasSelectedDelete={selectedItems.has('.cloud_delete')}
                        viewMode={viewMode} isSearchOpen={isSearchOpen} isCompact={isCompact}
                        pinnedPaths={pinnedPaths}
                        onPinFolder={onPinFolder}
                        onUnpinFolder={onUnpinFolder}
                      />
                    );
                  })}
                </div>
              ) : (
                <div
                  style={{
                    height: `${String(rowVirtualizer.getTotalSize())}px`,
                    width: '100%',
                    position: 'relative',
                  }}
                >
                  {rowVirtualizer.getVirtualItems().map((virtualRow) => {
                    const index = virtualRow.index;
                    const file = (displayItems.items ?? [])[index];
                    const isSelected = selectedItems.has(file.name);
                    const isHidden = file.name.startsWith('.');
                    const filePath = joinFilePath(currentPath, file.name);
                    const isCut = clipboardOperation === 'cut' && clipboardItems.includes(filePath);

                    return (
                      <div
                        key={virtualRow.key}
                        data-index={index}
                        ref={rowVirtualizer.measureElement}
                        style={{
                          position: 'absolute',
                          top: 0,
                          left: 0,
                          width: '100%',
                          transform: `translateY(${String(virtualRow.start)}px)`,
                        }}
                        className={useMobileRows ? undefined : "pb-1"}
                      >
                        <FileListItem
                          key={file.name}
                          file={file}
                          index={index}
                          isSelected={isSelected}
                          isSelectionMode={isSelectionMode}
                          useMobileRows={useMobileRows}
                          onSelectItem={onSelectItem}
                          isHidden={isHidden}
                          isCut={isCut}
                          isRecycleBin={isRecycleBin}
                          transitioningFolder={transitioningFolder}
                          handleItemClick={handleItemClick}
                          handleContextMenu={handleContextMenu}
                          handlePointerDown={handlePointerDown}
                          handleItemDoubleClick={handleItemDoubleClick}
                          handleTouchStart={handleTouchStart}
                          handleTouchEnd={handleTouchEnd}
                          handleTouchMove={handleTouchMove}
                          onRename={onRename}
                          onDelete={onDelete}
                          onDownload={onDownload}
                          onProperties={onProperties}
                          onShare={onShare}
                          onCut={onCut}
                          onCopy={onCopy}
                          onPaste={onPaste}
                          onFileContextMenu={onFileContextMenu}
                          clipboardItemsCount={clipboardItemsCount}
                          clipboardOperation={clipboardOperation}
                          clipboardSourceDir={clipboardSourceDir}
                          currentPath={currentPath}
                          selectedItemsSize={selectedItems.size}
                          hasSelectedDelete={selectedItems.has('.cloud_delete')}
                          viewMode={viewMode} isSearchOpen={isSearchOpen} isCompact={isCompact}
                          pinnedPaths={pinnedPaths}
                          onPinFolder={onPinFolder}
                          onUnpinFolder={onUnpinFolder}
                        />
                      </div>
                    );
                  })}
                </div>
              )}
            
            {/* Counts acting as spacer */}
            {footer}
          </div>
        )}
        <div
          className="md:hidden"
          style={{
            height: `calc(${isSelectionMode && clipboardItemsCount > 0 ? "11.5rem" : isSelectionMode ? "7rem" : clipboardItemsCount > 0 ? "6.5rem" : "5.5rem"} + env(safe-area-inset-bottom))`,
          }}
          aria-hidden="true"
        />
      </div>
    </div>
  );

  return (
    <div 
      className="flex flex-col h-full w-full relative min-h-0"
      onDragEnter={handleDragEnter}
      onDragLeave={handleDragLeave}
      onDragOver={handleDragOver}
      onDrop={handleDrop}
    >
      {/* Drag Overlay */}
      {isDragging && (
        <div className="absolute inset-0 z-50 bg-primary/10 backdrop-blur-sm border-2 border-dashed border-primary rounded-lg flex flex-col items-center justify-center pointer-events-none transition-all">
          <UploadCloud className="w-16 h-16 text-primary mb-4 animate-bounce" />
          <h3 className="text-2xl font-bold text-primary">Drop files here to upload</h3>
          <p className="text-primary/80 mt-2">Uploading to: {currentPath === "/" ? "Root" : currentPath}</p>
        </div>
      )}

      {/* Table Header */}
      <div
        data-desktop-file-header
        className="hidden md:flex items-center border-b font-semibold py-3 md:py-0 md:h-9 md:pointer-coarse:h-11 px-4 md:pl-5 md:pr-8 text-base md:text-sm bg-muted/30 shrink-0 overflow-y-scroll scrollbar scrollbar-thumb-transparent scrollbar-track-transparent"
      >
        {isSearchOpen ? (
          <FileSearchBar
            query={searchQuery}
            caseSensitive={searchCaseSensitive}
            onQueryChange={onSearchQueryChange}
            onToggleCaseSensitive={onToggleSearchCaseSensitive}
            onClose={onSearchClose}
          />
        ) : viewMode === 'list' ? (
          <>
            <div 
              className="flex-1 text-left text-muted-foreground flex items-center cursor-pointer hover:text-foreground transition-colors group"
              onClick={() => onSortChange?.('name')}
            >
              Name
              {sortField === 'name' && (
                sortOrder === 'asc' ? <ArrowUp className="ml-1 h-3 w-3" /> : <ArrowDown className="ml-1 h-3 w-3" />
              )}
            </div>
            <div 
              className="w-24 md:w-32 hidden lg:flex justify-end text-muted-foreground items-center cursor-pointer hover:text-foreground transition-colors group"
              onClick={() => onSortChange?.('size')}
            >
              Size
              {sortField === 'size' && (
                sortOrder === 'asc' ? <ArrowUp className="ml-1 h-3 w-3" /> : <ArrowDown className="ml-1 h-3 w-3" />
              )}
            </div>
            <div 
              className="w-32 md:w-48 hidden lg:flex justify-end text-muted-foreground items-center cursor-pointer hover:text-foreground transition-colors group"
              onClick={() => onSortChange?.('modified')}
            >
              Last Modified
              {sortField === 'modified' && (
                sortOrder === 'asc' ? <ArrowUp className="ml-1 h-3 w-3" /> : <ArrowDown className="ml-1 h-3 w-3" />
              )}
            </div>
          </>
        ) : (
          <div className="flex-1 flex items-center">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <div className="text-left text-muted-foreground flex items-center cursor-pointer hover:text-foreground transition-colors group">
                  Sort by: {sortField === 'name' ? 'Name' : sortField === 'size' ? 'Size' : sortField === 'modified' ? 'Modified' : 'Name'}
                  {sortOrder === 'asc' ? <ArrowUp className="ml-1 h-3 w-3" /> : <ArrowDown className="ml-1 h-3 w-3" />}
                </div>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="w-48">
                <DropdownMenuRadioGroup value={sortField ?? 'name'} onValueChange={(val) => setSortField?.(val as 'name' | 'size' | 'modified')}>
                  <DropdownMenuRadioItem value="name">Name</DropdownMenuRadioItem>
                  <DropdownMenuRadioItem value="size">Size</DropdownMenuRadioItem>
                  <DropdownMenuRadioItem value="modified">Modified</DropdownMenuRadioItem>
                </DropdownMenuRadioGroup>
                <DropdownMenuSeparator />
                <DropdownMenuRadioGroup value={sortOrder ?? 'asc'} onValueChange={(val) => {
                  setSortOrder?.(val as 'asc' | 'desc');
                  if (!sortField) setSortField?.('name');
                }}>
                  <DropdownMenuRadioItem value="asc">Ascending</DropdownMenuRadioItem>
                  <DropdownMenuRadioItem value="desc">Descending</DropdownMenuRadioItem>
                </DropdownMenuRadioGroup>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={() => { setSortField?.(null); setSortOrder?.('asc'); }}>
                  Default (Name Asc)
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        )}
      </div>

      <ContextMenu>
        <ContextMenuTrigger asChild>
          <div className="flex-1 min-h-0 flex flex-col">
            {fileListContainer}
          </div>
        </ContextMenuTrigger>
        <ContextMenuContent className="w-64">
          <ContextMenuItem onClick={(e) => { e.stopPropagation(); onCreateFolder(); }} disabled={isRecycleBin}>
            <Folder className="mr-2 h-4 w-4" />
            New Folder
          </ContextMenuItem>
          <ContextMenuItem
            onClick={(e) => { e.stopPropagation(); onPaste(); }}
            disabled={clipboardItemsCount === 0 || (clipboardOperation === 'cut' && clipboardSourceDir === currentPath) || isRecycleBin}
          >
            <Clipboard className="mr-2 h-4 w-4" />
            Paste
          </ContextMenuItem>
          <ContextMenuSeparator />
          <ContextMenuItem onClick={(e) => { e.stopPropagation(); onProperties(undefined, true); }}>
            <Info className="mr-2 h-4 w-4" />
            Info
          </ContextMenuItem>
        </ContextMenuContent>
      </ContextMenu>

      {/* Long-press preview overlay (mobile selection mode) */}
      <LongPressPreviewModal
        file={previewFile}
        onClose={() => { setPreviewFile(null); }}
      />
    </div>
  );
}
