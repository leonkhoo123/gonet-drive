import { useState, useEffect, useRef, useCallback, lazy, Suspense } from "react";
import DefaultLayout from "@/layouts/DefaultLayout";
import VersionTag from "@/components/custom/versionTag";

// Lazy load heavy viewer components
const VideoPlayerModalGeneric = lazy(() => import("@/components/custom/videoPlayerModalGeneric"));
// POC: the compressed (on-the-fly transcode) player is the default for custom mode.
const VideoPlayerCompressModalV2 = lazy(() => import("@/components/custom/videoPlayerCompressModalV2"));
const PhotoViewerModal = lazy(() => import("@/components/custom/photoViewerModal"));
const TextViewerModal = lazy(() => import("@/components/custom/textViewerModal"));
const PdfViewerModal = lazy(() => import("@/components/custom/pdfViewerModal"));
const MusicPreviewModal = lazy(() => import("@/components/custom/musicPreviewModal").then(module => ({ default: module.MusicPreviewModal })));

import { useFileManager } from "@/hooks/useFileManager";
import HomeSidebar from "@/components/home/HomeSidebar";
import HomeBreadcrumb from "@/components/home/HomeBreadcrumb";
import HomeToolbar from "@/components/home/HomeToolbar";
import HomeFileList from "@/components/home/HomeFileList";
import { HomeMobileBrowserChrome } from "@/components/home/HomeMobileBrowserChrome";
import { MobileSelectionActions } from "@/components/file-browser/MobileSelectionActions";
import { useMobileScrollState } from "@/components/file-browser/useMobileScrollState";
import { OperationQueueProgress } from "@/components/custom/operationQueueProgress";
import HomePropertiesModal from "@/components/home/HomePropertiesModal";
import HomeShareDialog from "@/components/home/HomeShareDialog";
import HomeDownloadDirDialog from "@/components/home/HomeDownloadDirDialog";
import HomeDeleteDialog from "@/components/home/HomeDeleteDialog";
import HomeRenameDialog from "@/components/home/HomeRenameDialog";
import HomeCreateFolderDialog from "@/components/home/HomeCreateFolderDialog";
import HomeDuplicateCheckDialog from "@/components/home/HomeDuplicateCheckDialog";
import { useAppHealth } from "@/hooks/useAppHealth";
import { useHomeKeyboardShortcuts } from "@/hooks/useHomeKeyboardShortcuts";
import { MobileClipboardToast } from "@/components/home/MobileClipboardToast";
import { MobileFloatingActionButton } from "@/components/home/MobileFloatingActionButton";
import { usePinnedFolders } from "@/hooks/usePinnedFolders";
import { useMobileViewport } from "@/hooks/useMobileViewport";
import { isVirtualRecycleBinPath, joinFilePath } from "@/components/file-browser/paths";
import type { FileActionAccessPolicy } from "@/hooks/useFileManager/fileActionPolicy";

export default function HomePage() {
  const [isSidebarOpen, setIsSidebarOpen] = useState(window.innerWidth >= 1024);
  const accessPolicyRef = useRef<FileActionAccessPolicy>({});
  const canUploadRef = useRef(false);
  const getAccessPolicy = useCallback(() => accessPolicyRef.current, []);

  const { healthData, isWsConnected, isHealthConnected } = useAppHealth();
  
  const {
    items,
    isLoading,
    error,
    selectedVideo,
    setSelectedVideo,
    selectedPhoto,
    setSelectedPhoto,
    selectedMusic,
    setSelectedMusic,
    selectedDocument,
    setSelectedDocument,
    selectedPdf,
    setSelectedPdf,
    currentPath,
    selectedItems,
    isSelectionMode,
    clipboardItems,
    handleClearSelection,
    handleEnterSelectionMode,
    handleSelectAll,
    handleToggleSelectAll,
    handleSelectItem,
    handleCut,
    handleCopy,
    handlePaste,
    handleClearClipboard,
    handleDelete,
    handleEmptyRecycleBin,
    confirmDelete,
    isDeleteDialogOpen,
    setIsDeleteDialogOpen,
    itemsToDelete,
    handleRename,
    confirmRename,
    itemToRename,
    isRenameDialogOpen,
    setIsRenameDialogOpen,
    handleCreateFolder,
    confirmCreateFolder,
    isCreateFolderDialogOpen,
    setIsCreateFolderDialogOpen,
    handleBack,
    handleFileClick,
    handleFileContextMenu,
    handleFileDoubleClick,
    handlePlayerClose,
    handleRefresh,
    handleProperties,
    propertiesData,
    isPropertiesDialogOpen,
    setIsPropertiesDialogOpen,
    isShareDialogOpen,
    setIsShareDialogOpen,
    itemToShare,
    itemToShareIsFile,
    handleShare,
    handleUploadFiles,
    executeUpload,
    isUploadDuplicateCheckDialogOpen,
    setIsUploadDuplicateCheckDialogOpen,
    isUploadDuplicateChecking,
    uploadDuplicateItems,
    setPendingUploads,
    handleDownload,
    isDownloadDirDialogOpen,
    setIsDownloadDirDialogOpen,
    confirmDownloadDir,
    isDuplicateCheckDialogOpen,
    setIsDuplicateCheckDialogOpen,
    isDuplicateChecking,
    duplicateItems,
    executePaste,
    sortField,
    setSortField,
    sortOrder,
    setSortOrder,
    handleSortChange,
    visibleItems,
    searchQuery,
    searchCaseSensitive,
    isSearchOpen,
    handleSearchOpen,
    handleSearchClose,
    setSearchQuery,
    toggleCaseSensitive,
  } = useFileManager({ uploadChunkSize: healthData?.upload_chunk_size, getAccessPolicy });

  const {
    pinnedFolders,
    isEditMode: isPinnedEditMode,
    pinnedPaths,
    pin: pinFolder,
    unpin: unpinFolder,
    reorder: reorderPins,
    toggleEditMode: togglePinnedEditMode,
  } = usePinnedFolders();

  const isMobileViewport = useMobileViewport();
  const visibleItemNames = (visibleItems?.items ?? []).map(item => item.name);
  const visibleCount = visibleItemNames.length;
  const allVisibleSelected = visibleCount > 0 && visibleItemNames.every(name => selectedItems.has(name));
  const isRecycleBin = isVirtualRecycleBinPath(currentPath);
  const hasRecycleBinSelection = selectedItems.has('.cloud_delete');
  const canModifyOutsideBin = !isRecycleBin && !hasRecycleBinSelection;
  canUploadRef.current = canModifyOutsideBin;
  accessPolicyRef.current = {
    canCut: canModifyOutsideBin,
    canCopy: canModifyOutsideBin,
    canPaste: canModifyOutsideBin,
    canRename: canModifyOutsideBin,
    canCreateFolder: canModifyOutsideBin,
    canUpload: (_files, targetPath) => canUploadRef.current && !isVirtualRecycleBinPath(targetPath),
    canDelete: !hasRecycleBinSelection,
    canDownload: canModifyOutsideBin,
    canShare: canModifyOutsideBin,
    canEmptyRecycleBin: currentPath === '/.cloud_delete',
  };

  const {
    scrollElement,
    setScrollElement,
    isScrolled,
    chromeHeight,
    setChromeHeight,
  } = useMobileScrollState(`${isMobileViewport ? "mobile" : "desktop"}\u0000${currentPath}\u0000${searchQuery}\u0000${isSearchOpen ? "open" : "closed"}`);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);
  const resetMobileFileInputs = () => {
    if (fileInputRef.current) fileInputRef.current.value = "";
    if (folderInputRef.current) folderInputRef.current.value = "";
  };
  const handleMobileFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    try {
      if (canUploadRef.current && event.target.files && event.target.files.length > 0) {
        void handleUploadFiles(Array.from(event.target.files), currentPath);
      }
    } finally {
      resetMobileFileInputs();
    }
  };
  const chooseUploadFiles = () => {
    if (canUploadRef.current) fileInputRef.current?.click();
  };
  const chooseUploadFolder = () => {
    if (canUploadRef.current) folderInputRef.current?.click();
  };

  const selectedItemName = selectedItems.size === 1 ? [...selectedItems][0] : null;
  const selectedFolderItem = selectedItemName
    ? (items?.items ?? []).find(i => i.name === selectedItemName && i.type === 'dir')
    : null;
  const selectedFolderPath = selectedFolderItem
    ? joinFilePath(currentPath, selectedFolderItem.name)
    : null;
  const isPinned = selectedFolderPath ? pinnedPaths.has(selectedFolderPath) : false;

  // Video files of the current folder, in the list's current sort order, used
  // by the player's auto-play to advance to the next clip.
  const videoFiles = (visibleItems?.items ?? []).filter(
    (item) => item.media_type === "video"
  );

  useEffect(() => {
    const handleResize = () => {
      if (window.innerWidth < 1024) {
        setIsSidebarOpen(false);
      } else {
        setIsSidebarOpen(true);
      }
    };
    
    handleResize();
    window.addEventListener('resize', handleResize);
    return () => { window.removeEventListener('resize', handleResize); };
  }, []);

  useHomeKeyboardShortcuts({
    handleRefresh,
    handleSelectAll,
    handleCopy,
    handleCut,
    handlePaste,
    handleBack,
    isRenameDialogOpen,
    isCreateFolderDialogOpen,
    isDeleteDialogOpen,
    isPropertiesDialogOpen,
    isDownloadDirDialogOpen,
    selectedVideo,
    selectedPhoto,
  });

  const toggleSidebar = () => { setIsSidebarOpen(!isSidebarOpen); };

  return (
    <DefaultLayout>
      <div className="flex flex-1 w-full overflow-hidden relative">
        <HomeSidebar 
          isOpen={isSidebarOpen} 
          onClose={() => { setIsSidebarOpen(false); }} 
          isWsConnected={isWsConnected}
          isHealthConnected={isHealthConnected}
          titleName={healthData?.service_name}
          storageUsage={items?.storage}
          pinnedFolders={pinnedFolders}
          isPinnedEditMode={isPinnedEditMode}
          onTogglePinnedEditMode={togglePinnedEditMode}
          onUnpinFolder={(path: string) => { void unpinFolder(path); }}
          onReorderPinned={(paths: string[]) => { void reorderPins(paths); }}
        />

        <div className="flex-1 flex flex-col min-w-0 bg-background overflow-hidden relative" onClick={(e) => {
          // Prevent clearing selection if clicking inside a toolbar button, menu, dialog, or popover
          const target = e.target as HTMLElement;
          if (
            target.closest('button') ||
            target.closest('[role="menuitem"]') ||
            target.closest('[role="dialog"]') ||
            target.closest('[data-radix-popper-content-wrapper]')
          ) {
            return;
          }
          handleClearSelection();
        }}>
          {isMobileViewport && !isSidebarOpen && <HomeMobileBrowserChrome
            currentPath={currentPath}
            isFolderEmpty={!items?.items || items.items.length === 0}
            isRefreshing={isLoading}
            isScrolled={isScrolled}
            isSelectionMode={isSelectionMode}
            selectedCount={selectedItems.size}
            visibleCount={visibleCount}
            allVisibleSelected={allVisibleSelected}
            clipboardItemsCount={clipboardItems.items.length}
            clipboardOperation={clipboardItems.operation}
            clipboardSourceDir={clipboardItems.sourceDir}
            onToggleSidebar={toggleSidebar}
            onEnterSelectionMode={handleEnterSelectionMode}
            onCancelSelection={handleClearSelection}
            onToggleSelectAll={handleToggleSelectAll}
            onRefresh={() => { void handleRefresh(); }}
            onCreateFolder={handleCreateFolder}
            onChooseUploadFiles={chooseUploadFiles}
            onChooseUploadFolder={chooseUploadFolder}
            onPaste={() => { void handlePaste(); }}
            onDownload={() => { handleDownload(); }}
            onProperties={(name, isCurrentDir) => { void handleProperties(name, isCurrentDir); }}
            onShare={(name, isCurrentDir, isFile) => { handleShare(name, isCurrentDir, isFile); }}
            onEmptyRecycleBin={() => { handleEmptyRecycleBin((items?.items ?? []).map(i => i.name)); }}
            sortProps={{ sortField, setSortField, sortOrder, setSortOrder }}
            isSearchOpen={isSearchOpen}
            onSearchOpen={handleSearchOpen}
            searchProps={{
              query: searchQuery,
              caseSensitive: searchCaseSensitive,
              onQueryChange: setSearchQuery,
              onToggleCaseSensitive: toggleCaseSensitive,
              onClose: handleSearchClose,
            }}
            onChromeHeightChange={setChromeHeight}
          />}

          {!isMobileViewport && <div className="hidden md:block">
            <HomeBreadcrumb
              currentPath={currentPath}
              onToggleSidebar={toggleSidebar}
              onProperties={(name, isCurrentDir) => { void handleProperties(name, isCurrentDir); }}
              onShare={(name, isCurrentDir, isFile) => { handleShare(name, isCurrentDir, isFile); }}
              onRefresh={() => { void handleRefresh(); }}
              onEmptyRecycleBin={() => { handleEmptyRecycleBin((items?.items ?? []).map(i => i.name)); }}
              onCreateFolder={handleCreateFolder}
              isRefreshing={isLoading}
            />
          </div>}

          {!isMobileViewport && <div className="hidden md:block">
            <HomeToolbar
              currentPath={currentPath}
              selectedItemsSize={selectedItems.size}
              clipboardItemsCount={clipboardItems.items.length}
              clipboardOperation={clipboardItems.operation}
              clipboardSourceDir={clipboardItems.sourceDir}
              isFolderEmpty={!items?.items || items.items.length === 0}
              onBack={handleBack}
              onSelectAll={handleSelectAll}
              onCut={handleCut}
              onCopy={handleCopy}
              onPaste={() => { void handlePaste(); }}
              onRename={handleRename}
              onDelete={handleDelete}
              onDownload={handleDownload}
              onRefresh={() => { void handleRefresh(); }}
              onCreateFolder={handleCreateFolder}
              onUploadFiles={(files) => { void handleUploadFiles(files, currentPath); }}
              isRecycleBinSelected={selectedItems.has('.cloud_delete')}
              onEmptyRecycleBin={() => { handleEmptyRecycleBin((items?.items ?? []).map(i => i.name)); }}
              isRefreshing={isLoading}
              selectedFolderPath={selectedFolderPath}
              isPinned={isPinned}
              onPinFolder={(path: string) => { void pinFolder(path); }}
              onUnpinFolder={(path: string) => { void unpinFolder(path); }}
              onSearchOpen={handleSearchOpen}
            />
          </div>}

          <HomeFileList
            isLoading={isLoading}
            error={error}
            items={visibleItems}
            selectedItems={selectedItems}
            isSelectionMode={isMobileViewport ? isSelectionMode : false}
            onSelectItem={handleSelectItem}
            scrollElement={scrollElement}
            setScrollElement={setScrollElement}
            mobileChromeHeight={isMobileViewport ? chromeHeight : 0}
            onRefresh={() => { void handleRefresh(); }}
            onFileClick={handleFileClick}
            onFileContextMenu={handleFileContextMenu}
            onFileDoubleClick={handleFileDoubleClick}
            onCut={handleCut}
            onCopy={handleCopy}
            onRename={handleRename}
            onDelete={handleDelete}
            onPaste={() => { void handlePaste(); }}
            onProperties={(name, isCurrentDir) => { void handleProperties(name, isCurrentDir); }}
            onShare={(name, isCurrentDir, isFile) => { handleShare(name, isCurrentDir, isFile); }}
            onDownload={(name) => { handleDownload(name); }}
            onCreateFolder={handleCreateFolder}
            clipboardItems={clipboardItems.items}
            clipboardItemsCount={clipboardItems.items.length}
            clipboardOperation={clipboardItems.operation}
            clipboardSourceDir={clipboardItems.sourceDir}
            currentPath={currentPath}
            onUploadDrop={(files, path) => { void handleUploadFiles(files, path); }}
            onBack={handleBack}
            sortField={sortField}
            setSortField={setSortField}
            sortOrder={sortOrder}
            setSortOrder={setSortOrder}
            onSortChange={handleSortChange}
            pinnedPaths={pinnedPaths}
            onPinFolder={(path: string) => { void pinFolder(path); }}
            onUnpinFolder={(path: string) => { void unpinFolder(path); }}
            searchQuery={searchQuery}
            searchCaseSensitive={searchCaseSensitive}
            isSearchOpen={isSearchOpen}
            onSearchClose={handleSearchClose}
            onSearchQueryChange={setSearchQuery}
            onToggleSearchCaseSensitive={toggleCaseSensitive}
          />

          {isMobileViewport && !isSidebarOpen && isSelectionMode && (
            <MobileSelectionActions
              mode="owner"
              selectedCount={selectedItems.size}
              isRecycleBin={isRecycleBin}
              isRecycleBinSelected={hasRecycleBinSelection}
              selectedFolderPath={!isRecycleBin && !hasRecycleBinSelection ? selectedFolderPath : null}
              isPinned={isPinned}
              onCut={handleCut}
              onCopy={handleCopy}
              onDownload={() => { handleDownload(); }}
              onDelete={handleDelete}
              onRename={() => { handleRename(); }}
              onProperties={() => { void handleProperties(); }}
              onShare={() => {
                const selectedItem = selectedItemName
                  ? (items?.items ?? []).find(item => item.name === selectedItemName)
                  : undefined;
                handleShare(undefined, false, selectedItem?.type === 'file');
              }}
              onTogglePin={() => {
                if (!selectedFolderPath) return;
                if (isPinned) void unpinFolder(selectedFolderPath);
                else void pinFolder(selectedFolderPath);
              }}
            />
          )}
        </div>

        {!(isMobileViewport && !isSidebarOpen && (clipboardItems.items.length > 0 || isSelectionMode)) && (
          <OperationQueueProgress />
        )}

        {isMobileViewport && !isSidebarOpen && (
          <MobileClipboardToast
            clipboardItemsCount={clipboardItems.items.length}
            operation={clipboardItems.operation}
            sourceDir={clipboardItems.sourceDir}
            currentPath={currentPath}
            onPaste={handlePaste}
            onClearClipboard={handleClearClipboard}
            isSelectionMode={isSelectionMode}
            isRecycleBin={isRecycleBin}
          />
        )}

        <input
          type="file"
          multiple
          className="hidden"
          aria-label="Upload files"
          ref={fileInputRef}
          onChange={handleMobileFileChange}
        />
        <input
          type="file"
          multiple
          className="hidden"
          aria-label="Upload folder"
          ref={folderInputRef}
          {...{ webkitdirectory: "", directory: "" } as React.InputHTMLAttributes<HTMLInputElement>}
          onChange={handleMobileFileChange}
        />

        {isMobileViewport && !isRecycleBin && (
          <MobileFloatingActionButton
            isHidden={clipboardItems.items.length > 0 || isSelectionMode || isSidebarOpen}
            isRecycleBin={isRecycleBin}
            onCreateFolder={handleCreateFolder}
            onUploadFiles={(files) => handleUploadFiles(files, currentPath)}
          />
        )}
      </div>

      {selectedVideo && (
        <Suspense fallback={null}>
          {healthData?.video_mode === "custom" ? (
            <VideoPlayerCompressModalV2
              file={selectedVideo}
              isOpen={!!selectedVideo}
              videoFiles={videoFiles}
              onSelectVideo={setSelectedVideo}
              onVideoMutation={handleRefresh}
              onClose={(...args: [boolean, string, boolean, string, number]) => { void handlePlayerClose(...args); }}
            />
          ) : (
            <VideoPlayerModalGeneric
              file={selectedVideo}
              isOpen={!!selectedVideo}
              onClose={(...args: [boolean, string, boolean, string, number]) => { void handlePlayerClose(...args); }}
            />
          )}
        </Suspense>
      )}
      
      {selectedPhoto && (
        <Suspense fallback={null}>
          <PhotoViewerModal
            initialFile={selectedPhoto}
            allItems={visibleItems?.items ?? []}
            isOpen={!!selectedPhoto}
            onClose={() => { setSelectedPhoto(null); }}
          />
        </Suspense>
      )}
      <VersionTag />

      <HomeDeleteDialog
        isOpen={isDeleteDialogOpen}
        onOpenChange={setIsDeleteDialogOpen}
        onConfirm={confirmDelete}
        itemsToDeleteSize={itemsToDelete?.size ?? 0}
        currentPath={currentPath}
        isLoading={isLoading}
      />

      <HomeRenameDialog
        isOpen={isRenameDialogOpen}
        onOpenChange={setIsRenameDialogOpen}
        onConfirm={confirmRename}
        itemToRename={itemToRename}
        isLoading={isLoading}
        existingNames={(items?.items ?? []).map(item => item.name)}
      />

      <HomeCreateFolderDialog
        isOpen={isCreateFolderDialogOpen}
        onOpenChange={setIsCreateFolderDialogOpen}
        onConfirm={confirmCreateFolder}
        isLoading={isLoading}
        existingNames={(items?.items ?? []).map(item => item.name)}
      />

      <HomePropertiesModal
        isOpen={isPropertiesDialogOpen}
        onOpenChange={setIsPropertiesDialogOpen}
        data={propertiesData}
      />

      <HomeShareDialog
        isOpen={isShareDialogOpen}
        onOpenChange={setIsShareDialogOpen}
        itemPath={itemToShare}
        isFile={itemToShareIsFile}
      />

      <HomeDownloadDirDialog
        isOpen={isDownloadDirDialogOpen}
        onOpenChange={setIsDownloadDirDialogOpen}
        onConfirm={confirmDownloadDir}
        currentPath={currentPath}
      />

      <HomeDuplicateCheckDialog
        isOpen={isDuplicateCheckDialogOpen}
        onOpenChange={setIsDuplicateCheckDialogOpen}
        onConfirm={executePaste}
        onCancel={() => { setIsDuplicateCheckDialogOpen(false); }}
        duplicates={duplicateItems}
        isLoading={isLoading}
        isChecking={isDuplicateChecking}
      />

      <HomeDuplicateCheckDialog
        isOpen={isUploadDuplicateCheckDialogOpen}
        onOpenChange={setIsUploadDuplicateCheckDialogOpen}
        onConfirm={executeUpload}
        onCancel={() => { setIsUploadDuplicateCheckDialogOpen(false); setPendingUploads(null); }}
        duplicates={uploadDuplicateItems}
        isLoading={false}
        isChecking={isUploadDuplicateChecking}
      />

      {selectedMusic && (
        <Suspense fallback={null}>
          <MusicPreviewModal
            file={selectedMusic} 
            isOpen={!!selectedMusic}
            onClose={() => { setSelectedMusic(null); }} 
          />
        </Suspense>
      )}

      {selectedDocument && (
        <Suspense fallback={null}>
          <TextViewerModal
            file={selectedDocument}
            isOpen={!!selectedDocument}
            onClose={() => { setSelectedDocument(null); }}
            editable
            onSaved={() => { void handleRefresh(); }}
          />
        </Suspense>
      )}

      {selectedPdf && (
        <Suspense fallback={null}>
          <PdfViewerModal
            file={selectedPdf}
            isOpen={!!selectedPdf}
            onClose={() => { setSelectedPdf(null); }}
          />
        </Suspense>
      )}
    </DefaultLayout>
  );
}
