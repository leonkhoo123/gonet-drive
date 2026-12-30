import { useState, useEffect, useRef, useCallback } from "react";
import { useParams, useNavigate, useLocation } from "react-router-dom";
import { Loader2 } from "lucide-react";
import DefaultLayout from "@/layouts/DefaultLayout";
import VersionTag from "@/components/custom/versionTag";
import { ShareMediaViewers } from "@/components/share/ShareMediaViewers";
import { useFileManager } from "@/hooks/useFileManager";
import ShareBreadcrumb from "@/components/share/ShareBreadcrumb";
import ShareToolbar from "@/components/share/ShareToolbar";
import ShareFileList from "@/components/share/ShareFileList";
import { ShareMobileBrowserChrome } from "@/components/share/ShareMobileBrowserChrome";
import {
  getShareDesktopAuthority,
  getShareEffectiveAuthority,
} from "@/components/share/shareAccess";
import { MobileSelectionActions } from "@/components/file-browser/MobileSelectionActions";
import { MobileBackToTopButton } from "@/components/file-browser/MobileBackToTopButton";
import { useMobileScrollState } from "@/components/file-browser/useMobileScrollState";
import { hasProtectedRecycleBinContent, isVirtualRecycleBinPath } from "@/components/file-browser/paths";
import SharePropertiesModal from "@/components/share/SharePropertiesModal";
import ShareDownloadDirDialog from "@/components/share/ShareDownloadDirDialog";
import ShareDeleteDialog from "@/components/share/ShareDeleteDialog";
import ShareCreateFolderDialog from "@/components/share/ShareCreateFolderDialog";
import ShareDuplicateCheckDialog from "@/components/share/ShareDuplicateCheckDialog";
import { ShareUploadFab } from "@/components/share/ShareUploadFab";

import { setShareMode } from "@/api/api-file";
import { useAppHealth } from "@/hooks/useAppHealth";
import { useViewportLayout } from "@/hooks/useViewportLayout";
import { OperationQueueProgress } from "@/components/custom/operationQueueProgress";
import { MobileClipboardToast } from "@/components/home/MobileClipboardToast";
import HomeRenameDialog from "@/components/home/HomeRenameDialog";
import { useTheme } from "@/components/theme-provider";
import { decodeGuestUrlToPath, encodeGuestPathToUrl, getRelativeUrlPath, isGuestRecycleBinRoute, updateGuestRecycleBinSearch } from "@/utils/utils";
import type { FileActionAccessPolicy } from "@/hooks/useFileManager/fileActionPolicy";

import { SharePageTitleBar } from "@/components/share/SharePageTitleBar";
import { useShareUploadController } from "@/components/share/useShareUploadController";
import { useShareKeyboardNavigation } from "@/components/share/useShareKeyboardNavigation";

export default function ShareHomePage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const baseRoute = `/share/${id ?? ''}/home`;
  const shareId = id ?? "";

  const [authority, setAuthority] = useState<string | null>(null);
  const accessPolicyRef = useRef<FileActionAccessPolicy>({});
  const confirmedDirectoryShareRef = useRef<{ shareId: string; isDirectory: boolean } | null>(null);
  const getAccessPolicy = useCallback(() => accessPolicyRef.current, []);

  const { healthData, isWsConnected, isHealthConnected } = useAppHealth();
  const { setTheme } = useTheme();

  useEffect(() => {
    // Set global share mode for API calls
    setShareMode(true);

    if (!sessionStorage.getItem("share_theme_toggled")) {
      setTheme("system");
    }

    // Check if we have authority stored, if not redirect back to verify
    const auth = sessionStorage.getItem("share_authority");
    if (!auth || !id) {
      void navigate(id ? `/share/${id}` : '/', { replace: true });
    } else {
      setAuthority(auth);
    }

    return () => {
      setShareMode(false);
    };
  }, [id, navigate, setTheme]);

  const {
    items: listingItems,
    visibleItems: listedVisibleItems,
    isLoading: managerIsLoading,
    error: managerError,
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
    currentPath: managerCurrentPath,
    shareRoot: managerShareRoot,
    isRecycleBinShare,
    loadedBaseRoute,
    selectedItems,
    isSelectionMode,
    handleClearSelection,
    handleEnterSelectionMode,
    handleSelectAll,
    handleToggleSelectAll,
    handleSelectItem,
    handleDelete,
    confirmDelete,
    isDeleteDialogOpen,
    setIsDeleteDialogOpen,
    itemsToDelete,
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
    sortField,
    setSortField,
    sortOrder,
    setSortOrder,
    handleSortChange,
    handleCut,
    handleCopy,
    handlePaste,
    handleRename,
    clipboardItems,
    handleClearClipboard,
    isRenameDialogOpen,
    setIsRenameDialogOpen,
    confirmRename,
    itemToRename,
    searchQuery,
    searchCaseSensitive,
    isSearchOpen,
    handleSearchOpen,
    handleSearchClose,
    setSearchQuery,
    toggleCaseSensitive,
  } = useFileManager({ baseRoute, uploadChunkSize: healthData?.upload_chunk_size, getAccessPolicy });

  const routeMismatch = !!loadedBaseRoute && loadedBaseRoute !== baseRoute;
  const items = !routeMismatch && loadedBaseRoute === baseRoute ? listingItems : undefined;
  const visibleItems = !routeMismatch && loadedBaseRoute === baseRoute ? listedVisibleItems : undefined;
  const isLoading = routeMismatch ? true : managerIsLoading;
  const error = routeMismatch ? false : managerError;
  const shareRoot = !routeMismatch ? managerShareRoot : "";
  const hasExplicitOrdinaryShareRoot = !!shareRoot && !isVirtualRecycleBinPath(shareRoot);
  const routeHasRecycleBinFlag = isGuestRecycleBinRoute(location.search);
  const routePath = decodeGuestUrlToPath(
    getRelativeUrlPath(location.pathname, baseRoute),
    { stripVirtualBinPrefix: !hasExplicitOrdinaryShareRoot && (routeHasRecycleBinFlag || (!routeMismatch && isRecycleBinShare)) },
  );
  const currentPath = listingItems && loadedBaseRoute === baseRoute ? managerCurrentPath : routePath;

  if (items && !error && loadedBaseRoute === baseRoute) {
    confirmedDirectoryShareRef.current = {
      shareId,
      isDirectory: items.is_single_file === false,
    };
  }
  const hasConfirmedDirectoryShare =
    confirmedDirectoryShareRef.current?.shareId === shareId &&
    confirmedDirectoryShareRef.current.isDirectory;

  // Chrome/Back use only a *known* single-file value. Unknown loading and
  // error states remain ordinary guest navigation; authority still fails closed.
  const isSingleFile = items?.is_single_file === true;
  const isRecycleBin = !routeMismatch && isRecycleBinShare;
  const isRecycleBinSelected = isRecycleBin && selectedItems.has('.cloud_delete');
  const hasProtectedRouteOrListing = hasProtectedRecycleBinContent(currentPath, items?.items);
  const isProtectedOrdinaryShareContent =
    !isRecycleBin &&
    hasProtectedRouteOrListing &&
    !(routeHasRecycleBinFlag && !items && !error);
  const effectiveAuthority = getShareEffectiveAuthority(authority, items, error, isLoading);
  const desktopAuthority = getShareDesktopAuthority(
    authority,
    items,
    error,
    hasConfirmedDirectoryShare,
  );
  const { tier, isMobile, useMobileRows } = useViewportLayout();
  const handleSelectAllForViewport = useMobileRows ? handleToggleSelectAll : handleSelectAll;
  const mutationAuthority = isMobile ? effectiveAuthority : desktopAuthority;
  const visibleItemNames = (visibleItems?.items ?? []).map(item => item.name);
  const visibleCount = visibleItemNames.length;
  const allVisibleSelected = visibleCount > 0 && visibleItemNames.every(name => selectedItems.has(name));
  const selectedItemName = selectedItems.size === 1 ? [...selectedItems][0] : null;

  const hasModifySession =
    authority === "modify" && sessionStorage.getItem("share_authority") === "modify";
  const canMutateLocation =
    mutationAuthority === 'modify' &&
    !isSingleFile &&
    !isRecycleBin &&
    !isRecycleBinSelected &&
    !isProtectedOrdinaryShareContent &&
    !error;
  const canDeleteLocation =
    mutationAuthority === 'modify' &&
    !isSingleFile &&
    !isRecycleBinSelected &&
    !isProtectedOrdinaryShareContent &&
    !error;
  const canDownloadLocation = !isRecycleBin && !isRecycleBinSelected && !isProtectedOrdinaryShareContent;

  const {
    canUpload,
    fileInputRef,
    folderInputRef,
    handleFileChange,
    requestShareUpload,
    rejectUpload,
    chooseUploadFiles,
    chooseUploadFolder,
  } = useShareUploadController({
    shareId,
    authority,
    currentPath,
    shareRoot,
    items,
    error,
    isLoading,
    isSingleFile,
    isRecycleBin,
    isRecycleBinSelected,
    mutationAuthority,
    hasModifySession,
    handleUploadFiles,
  });

  accessPolicyRef.current = {
    canCut: canMutateLocation,
    canCopy: canMutateLocation,
    canPaste: canMutateLocation,
    canRename: canMutateLocation,
    canCreateFolder: canMutateLocation,
    canDelete: canDeleteLocation,
    canDownload: canDownloadLocation,
    canShare: false,
    canEmptyRecycleBin: false,
    canUpload,
  };

  const {
    scrollElement,
    setScrollElement,
    isScrolled,
    chromeHeight,
    setChromeHeight,
  } = useMobileScrollState(`${tier}\u0000${currentPath}\u0000${searchQuery}`);

  useEffect(() => {
    if (!isProtectedOrdinaryShareContent) return;
    setIsDeleteDialogOpen(false);
    setIsRenameDialogOpen(false);
    setIsCreateFolderDialogOpen(false);
    setIsDownloadDirDialogOpen(false);
    setIsPropertiesDialogOpen(false);
    handleClearSelection();
    setSelectedVideo(null);
    setSelectedPhoto(null);
    setSelectedMusic(null);
    setSelectedDocument(null);
    setSelectedPdf(null);
  }, [
    isProtectedOrdinaryShareContent,
    setIsDeleteDialogOpen,
    setIsRenameDialogOpen,
    setIsCreateFolderDialogOpen,
    setIsDownloadDirDialogOpen,
    setIsPropertiesDialogOpen,
    handleClearSelection,
    setSelectedVideo,
    setSelectedPhoto,
    setSelectedMusic,
    setSelectedDocument,
    setSelectedPdf,
  ]);

  // Canonicalize an API-confirmed bin share with an explicit query flag, and
  // remove an invalid flag from an ordinary share. Literal guest paths are
  // never reclassified from the route alone.
  useEffect(() => {
    if (!items || loadedBaseRoute !== baseRoute) return;
    if (!isRecycleBin && !routeHasRecycleBinFlag) return;

    // Use the path from this location, not the possibly stale manager state,
    // so canonicalization can never cancel a directory navigation.
    const expectedPathname = routePath === "/" && !isRecycleBin
      ? baseRoute
      : `${baseRoute}${encodeGuestPathToUrl(routePath, isRecycleBin)}`;
    const expectedSearch = updateGuestRecycleBinSearch(location.search, isRecycleBin);
    if (location.pathname !== expectedPathname || location.search !== expectedSearch) {
      void navigate(`${expectedPathname}${expectedSearch}`, { replace: true });
    }
  }, [items, loadedBaseRoute, baseRoute, routePath, routeHasRecycleBinFlag, isRecycleBin, location.pathname, location.search, navigate]);

  useShareKeyboardNavigation({
    handleRefresh,
    handleSelectAll: handleSelectAllForViewport,
    handleBack,
    isCreateFolderDialogOpen,
    isDeleteDialogOpen,
    isPropertiesDialogOpen,
    isDownloadDirDialogOpen,
    selectedVideo,
    selectedPhoto,
  });

  if (!authority) {
    return (
      <DefaultLayout>
        <div className="flex flex-1 items-center justify-center">
          <Loader2 className="h-10 w-10 animate-spin text-muted-foreground" />
        </div>
      </DefaultLayout>
    );
  }

  const operationAuthority = isMobile ? effectiveAuthority : desktopAuthority;
  const suppressMobileOperationQueue = isMobile &&
    (clipboardItems.items.length > 0 || isSelectionMode);

  return (
    <DefaultLayout>
      <div className="flex flex-1 w-full overflow-hidden relative">
        <div className="flex-1 flex flex-col min-w-0 bg-background overflow-hidden" onClick={(e) => {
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
          {/* Top Title Bar */}
          {!isMobile && (
            <SharePageTitleBar
              serviceName={healthData?.service_name}
              isHealthConnected={isHealthConnected}
              isWsConnected={isWsConnected}
              authority={isProtectedOrdinaryShareContent ? 'view' : desktopAuthority}
            />
          )}

          {isMobile && <ShareMobileBrowserChrome
            currentPath={currentPath}
            shareRoot={shareRoot}
            serviceName={healthData?.service_name}
            authority={isProtectedOrdinaryShareContent ? 'view' : effectiveAuthority}
            isAccessDenied={isProtectedOrdinaryShareContent}
            isSingleFile={isSingleFile}
            isRecycleBin={isRecycleBin}
            isFolderEmpty={!items?.items || items.items.length === 0}
            isRefreshing={isLoading}
            isHealthConnected={isHealthConnected}
            isWsConnected={isWsConnected}
            isScrolled={isScrolled}
            isSelectionMode={isSelectionMode}
            selectedCount={selectedItems.size}
            visibleCount={visibleCount}
            allVisibleSelected={allVisibleSelected}
            clipboardItemsCount={clipboardItems.items.length}
            clipboardOperation={clipboardItems.operation}
            clipboardSourceDir={clipboardItems.sourceDir}
            onBack={handleBack}
            onEnterSelectionMode={handleEnterSelectionMode}
            onCancelSelection={handleClearSelection}
            onToggleSelectAll={handleToggleSelectAll}
            onRefresh={() => { void handleRefresh(); }}
            onPaste={() => { void handlePaste(); }}
            onDownload={() => { handleDownload(); }}
            onProperties={(name, isCurrentDir) => { void handleProperties(name, isCurrentDir); }}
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

          {!isMobile && <div className="hidden md:block">
            <ShareBreadcrumb
              currentPath={currentPath}
              shareRoot={shareRoot}
              isSingleFile={isSingleFile}
              isRecycleBin={isRecycleBin}
              onProperties={(name?: string, isCurrentDir?: boolean) => { void handleProperties(name, isCurrentDir); }}
              onRefresh={() => { void handleRefresh(); }}
              onCreateFolder={handleCreateFolder}
              authority={isProtectedOrdinaryShareContent ? 'view' : desktopAuthority}
              isAccessDenied={isProtectedOrdinaryShareContent}
              isRefreshing={isLoading}
            />
          </div>}

          {!isMobile && <div className="hidden md:block">
            <ShareToolbar
              currentPath={currentPath}
              shareRoot={shareRoot}
              selectedItemsSize={selectedItems.size}
              clipboardItemsCount={clipboardItems.items.length}
              clipboardOperation={clipboardItems.operation}
              clipboardSourceDir={clipboardItems.sourceDir}
              isFolderEmpty={!items?.items || items.items.length === 0}
              isSingleFile={isSingleFile}
              isRecycleBin={isRecycleBin}
              isRecycleBinSelected={isRecycleBinSelected}
              onBack={handleBack}
              onSelectAll={handleSelectAllForViewport}
              onCut={handleCut}
              onCopy={handleCopy}
              onPaste={() => { void handlePaste(); }}
              onRename={handleRename}
              onDelete={handleDelete}
              onDownload={handleDownload}
              onRefresh={() => { void handleRefresh(); }}
              onCreateFolder={handleCreateFolder}
              onUploadFiles={(files: File[]) => { requestShareUpload(files); }}
              onChooseUploadFiles={chooseUploadFiles}
              onChooseUploadFolder={chooseUploadFolder}
              authority={isProtectedOrdinaryShareContent ? 'view' : desktopAuthority}
              isAccessDenied={isProtectedOrdinaryShareContent}
              isRefreshing={isLoading}
              onSearchOpen={handleSearchOpen}
              onProperties={(name?: string, isCurrentDir?: boolean) => { void handleProperties(name, isCurrentDir); }}
              selectedItemName={selectedItemName}
            />
          </div>}

          <ShareFileList
            isLoading={isLoading}
            error={error}
            accessDenied={isProtectedOrdinaryShareContent}
            isRecycleBin={isRecycleBin}
            items={visibleItems}
            selectedItems={selectedItems}
            isSelectionMode={useMobileRows && !isProtectedOrdinaryShareContent ? isSelectionMode : false}
            onSelectItem={handleSelectItem}
            scrollElement={scrollElement}
            setScrollElement={setScrollElement}
            mobileChromeHeight={isMobile ? chromeHeight : 0}
            isScrolled={isScrolled}
            onRefresh={() => { void handleRefresh(); }}
            onFileClick={handleFileClick}
            onFileContextMenu={handleFileContextMenu}
            onFileDoubleClick={handleFileDoubleClick}
            onCut={handleCut}
            onCopy={handleCopy}
            onRename={handleRename}
            onDelete={handleDelete}
            onPaste={() => { void handlePaste(); }}
            onProperties={(name?: string, isCurrentDir?: boolean) => { void handleProperties(name, isCurrentDir); }}
            onDownload={(name?: string) => { handleDownload(name); }}
            onCreateFolder={handleCreateFolder}
            clipboardItems={clipboardItems.items}
            clipboardItemsCount={clipboardItems.items.length}
            clipboardOperation={clipboardItems.operation}
            clipboardSourceDir={clipboardItems.sourceDir}
            currentPath={currentPath}
            shareRoot={shareRoot}
            onUploadDrop={(files: File[], path: string) => {
              if (path !== currentPath) {
                rejectUpload();
                return;
              }
              requestShareUpload(files);
            }}
            onBack={handleBack}
            sortField={sortField}
            setSortField={setSortField}
            sortOrder={sortOrder}
            setSortOrder={setSortOrder}
            onSortChange={handleSortChange}
            authority={isProtectedOrdinaryShareContent ? 'view' : desktopAuthority}
            mobileAuthority={isProtectedOrdinaryShareContent ? 'view' : effectiveAuthority}
            searchQuery={searchQuery}
            searchCaseSensitive={searchCaseSensitive}
            isSearchOpen={isSearchOpen}
            onSearchClose={handleSearchClose}
            onSearchQueryChange={setSearchQuery}
            onToggleSearchCaseSensitive={toggleCaseSensitive}
          />

          {isMobile && isSelectionMode && !isProtectedOrdinaryShareContent && (
            <MobileSelectionActions
              mode={effectiveAuthority === 'modify' && !isSingleFile ? "share-modify" : "share-readonly"}
              selectedCount={selectedItems.size}
              isRecycleBin={isRecycleBin}
              isRecycleBinSelected={isRecycleBinSelected}
              onCut={handleCut}
              onCopy={handleCopy}
              onDownload={() => { handleDownload(); }}
              onDelete={handleDelete}
              onRename={() => { handleRename(); }}
              onProperties={() => { void handleProperties(); }}
            />
          )}

          <MobileBackToTopButton scrollElement={scrollElement} isVisible={isMobile && isScrolled && !isSelectionMode && clipboardItems.items.length === 0 && !isProtectedOrdinaryShareContent} />
        </div>

        {operationAuthority === 'modify' && !suppressMobileOperationQueue && (
          <OperationQueueProgress />
        )}

        {isMobile && effectiveAuthority === 'modify' && !isSingleFile && !isProtectedOrdinaryShareContent && clipboardItems.items.length > 0 && (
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
          aria-label="Upload files to share"
          ref={fileInputRef}
          onChange={handleFileChange}
        />
        <input
          type="file"
          multiple
          className="hidden"
          aria-label="Upload folder to share"
          ref={folderInputRef}
          {...{ webkitdirectory: "", directory: "" } as React.InputHTMLAttributes<HTMLInputElement>}
          onChange={handleFileChange}
        />

        <ShareUploadFab
          isVisible={isMobile && effectiveAuthority === 'modify' && !isSingleFile && !isRecycleBin && !isRecycleBinSelected && !isProtectedOrdinaryShareContent && !isSelectionMode && clipboardItems.items.length === 0}
          onCreateFolder={handleCreateFolder}
          onChooseUploadFiles={chooseUploadFiles}
          onChooseUploadFolder={chooseUploadFolder}
        />
      </div>

      <ShareMediaViewers
        selectedVideo={selectedVideo}
        selectedPhoto={selectedPhoto}
        selectedMusic={selectedMusic}
        selectedDocument={selectedDocument}
        selectedPdf={selectedPdf}
        visibleItems={visibleItems}
        handlePlayerClose={handlePlayerClose}
        setSelectedPhoto={setSelectedPhoto}
        setSelectedMusic={setSelectedMusic}
        setSelectedDocument={setSelectedDocument}
        setSelectedPdf={setSelectedPdf}
      />
      <VersionTag />

      <ShareDeleteDialog
        isOpen={isDeleteDialogOpen}
        onOpenChange={setIsDeleteDialogOpen}
        onConfirm={confirmDelete}
        itemsToDeleteSize={itemsToDelete?.size ?? 0}
        currentPath={currentPath}
        isPermanent={isRecycleBin}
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

      <ShareCreateFolderDialog
        isOpen={isCreateFolderDialogOpen}
        onOpenChange={setIsCreateFolderDialogOpen}
        onConfirm={confirmCreateFolder}
        isLoading={isLoading}
        existingNames={(items?.items ?? []).map(item => item.name)}
      />

      <SharePropertiesModal
        isOpen={isPropertiesDialogOpen}
        onOpenChange={setIsPropertiesDialogOpen}
        data={propertiesData}
      />

      <ShareDownloadDirDialog
        isOpen={isDownloadDirDialogOpen}
        onOpenChange={setIsDownloadDirDialogOpen}
        onConfirm={confirmDownloadDir}
        currentPath={currentPath}
      />

      <ShareDuplicateCheckDialog
        isOpen={isUploadDuplicateCheckDialogOpen}
        onOpenChange={setIsUploadDuplicateCheckDialogOpen}
        onConfirm={executeUpload}
        onCancel={() => {
          setIsUploadDuplicateCheckDialogOpen(false);
          setPendingUploads(null);
        }}
        duplicates={uploadDuplicateItems}
        isLoading={false}
        isChecking={isUploadDuplicateChecking}
      />

    </DefaultLayout>
  );
}
