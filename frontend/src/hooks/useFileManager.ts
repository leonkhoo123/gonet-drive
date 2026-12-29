import { useNavigate } from "react-router-dom";
import { useEffect, useRef, useState } from "react";
import { encodeGuestPathToUrl, encodePathToUrl, updateGuestRecycleBinSearch } from "@/utils/utils";
import { type FileInterface } from "@/api/api-file";
import {
  getGuestParentPath,
  isVirtualRecycleBinPath,
} from "@/components/file-browser/paths";
import { usePreferences } from "@/context/PreferencesContext";
import { useMobileViewport } from "@/hooks/useMobileViewport";

import { useFileSystem } from "./useFileManager/useFileSystem";
import { useFileSearch } from "./useFileManager/useFileSearch";
import { useFileSelection } from "./useFileManager/useFileSelection";
import { useFileOperations } from "./useFileManager/useFileOperations";
import { useFileUpload } from "./useFileManager/useFileUpload";
import { useVideoOperations } from "./useFileManager/useVideoOperations";
import { useKeyboardShortcuts } from "./useFileManager/useKeyboardShortcuts";
import {
  isFileActionAllowed,
  type FileActionPolicyGetter,
} from "./useFileManager/fileActionPolicy";

export function useFileManager({
  uploadChunkSize,
  baseRoute = "/home",
  getAccessPolicy,
}: {
  uploadChunkSize?: number,
  baseRoute?: string,
  getAccessPolicy?: FileActionPolicyGetter,
} = {}) {
  const navigate = useNavigate();
  const isShareRoute = baseRoute.startsWith("/share/");
  const isMobileViewport = useMobileViewport();
  const { showHidden } = usePreferences();

  // 1. Core File System (fetching, path, loading, errors)
  const {
    items,
    isLoading,
    setIsLoading,
    error,
    setError,
    currentPath,
    shareRoot,
    isRecycleBinShare,
    loadedBaseRoute,
    listingVersion,
    handleRefresh,
    handleThrottledRefresh,
    sortField,
    setSortField,
    sortOrder,
    setSortOrder,
    handleSortChange
  } = useFileSystem(baseRoute);
  const currentRecycleBinShare = loadedBaseRoute === baseRoute && isRecycleBinShare;

  // 1b. Client-side search filter for the currently viewed folder
  const {
    isOpen: isSearchOpen,
    query: searchQuery,
    caseSensitive: searchCaseSensitive,
    isFiltering: isSearchFiltering,
    filteredItems: visibleItems,
    openSearch,
    closeSearch,
    setQuery: setSearchQuery,
    toggleCaseSensitive,
  } = useFileSearch(items, currentPath);

  // 2. Video Operations (setSelectedVideo, player close, clean up)
  const {
    selectedVideo,
    setSelectedVideo,
    handlePlayerClose
  } = useVideoOperations({ currentPath, handleRefresh, setIsLoading, setError });

  const [selectedPhoto, setSelectedPhoto] = useState<FileInterface | null>(null);
  const [selectedMusic, setSelectedMusic] = useState<FileInterface | null>(null);
  const [selectedDocument, setSelectedDocument] = useState<FileInterface | null>(null);
  const [selectedPdf, setSelectedPdf] = useState<FileInterface | null>(null);

  // 3. Selection state and click handlers
  const {
    selectedItems,
    setSelectedItems,
    isSelectionMode,
    lastSelectedIndex,
    setLastSelectedIndex,
    selectionAnchorIndex,
    setSelectionAnchorIndex,
    handleClearSelection,
    handleEnterSelectionMode,
    handleSelectAll,
    handleToggleSelectAll,
    handleSelectItem,
    handleFileClick,
    handleFileContextMenu,
    handleFileDoubleClick
  } = useFileSelection(visibleItems, currentPath, setSelectedVideo, setSelectedPhoto, setSelectedMusic, setSelectedDocument, setSelectedPdf, baseRoute, currentRecycleBinShare);

  // Keep selection in sync with the search filter: prune hidden items and
  // clear selection when the search bar closes.
  const wasSearchOpenRef = useRef(false);
  useEffect(() => {
    if (wasSearchOpenRef.current && !isSearchOpen) {
      handleClearSelection();
    }
    wasSearchOpenRef.current = isSearchOpen;
  }, [isSearchOpen, handleClearSelection]);

  useEffect(() => {
    if (!isSearchFiltering) return;
    const visibleNames = new Set((visibleItems?.items ?? []).map(item => item.name));
    setSelectedItems(prev => {
      if ([...prev].every(name => visibleNames.has(name))) return prev;
      return new Set([...prev].filter(name => visibleNames.has(name)));
    });
  }, [isSearchFiltering, visibleItems, setSelectedItems]);

  // Mobile selection follows successful current listings. A failed refresh or
  // an in-flight refresh must not discard a selection merely because the listing
  // is temporarily unavailable. Returning the same Set avoids effect loops.
  useEffect(() => {
    if (!isMobileViewport || isLoading || error || !items) return;
    if (loadedBaseRoute && loadedBaseRoute !== baseRoute) return;

    const visibleNames = new Set((visibleItems?.items ?? []).map(item => item.name));
    setSelectedItems(prev => {
      const next = new Set([...prev].filter(name => visibleNames.has(name)));
      return next.size === prev.size ? prev : next;
    });
    setLastSelectedIndex(null);
    setSelectionAnchorIndex(null);
  }, [
    isMobileViewport,
    isLoading,
    error,
    items,
    visibleItems,
    loadedBaseRoute,
    baseRoute,
    listingVersion,
    setSelectedItems,
    setLastSelectedIndex,
    setSelectionAnchorIndex,
  ]);

  // Turning hidden files off is an explicit visibility change. Remove names
  // that can no longer be visible even if the accompanying listing refresh
  // later fails, but do not alter desktop's existing selection behavior.
  const previousShowHiddenRef = useRef(showHidden);
  useEffect(() => {
    const hiddenTurnedOff = previousShowHiddenRef.current && !showHidden;
    previousShowHiddenRef.current = showHidden;
    if (!isMobileViewport || !hiddenTurnedOff) return;

    setSelectedItems(prev => {
      const next = new Set([...prev].filter(name => !name.startsWith(".")));
      return next.size === prev.size ? prev : next;
    });
    setLastSelectedIndex(null);
    setSelectionAnchorIndex(null);
  }, [showHidden, isMobileViewport, setSelectedItems, setLastSelectedIndex, setSelectionAnchorIndex]);

  // Reset selection anchors only when the filter criteria change.
  useEffect(() => {
    setLastSelectedIndex(null);
    setSelectionAnchorIndex(null);
  }, [searchQuery, searchCaseSensitive, setLastSelectedIndex, setSelectionAnchorIndex]);

  // 4. File Actions (copy, cut, paste, delete, rename, properties, folder)
  const isRecycleBinView = isShareRoute
    ? currentRecycleBinShare
    : isVirtualRecycleBinPath(currentPath);

  const {
    clipboardItems,
    handleCut,
    handleCopy,
    handlePaste,
    handleClearClipboard,
    itemsToDelete,
    isDeleteDialogOpen,
    setIsDeleteDialogOpen,
    handleDelete,
    handleEmptyRecycleBin,
    confirmDelete,
    itemToRename,
    isRenameDialogOpen,
    setIsRenameDialogOpen,
    handleRename,
    confirmRename,
    isCreateFolderDialogOpen,
    setIsCreateFolderDialogOpen,
    handleCreateFolder,
    confirmCreateFolder,
    propertiesData,
    isPropertiesDialogOpen,
    setIsPropertiesDialogOpen,
    isPropertiesLoading,
    handleProperties,
    isShareDialogOpen,
    setIsShareDialogOpen,
    itemToShare,
    itemToShareIsFile,
    handleShare,
    handleDownload,
    isDownloadDirDialogOpen,
    setIsDownloadDirDialogOpen,
    confirmDownloadDir,
    isDuplicateCheckDialogOpen,
    setIsDuplicateCheckDialogOpen,
    isDuplicateChecking,
    duplicateItems,
    executePaste
  } = useFileOperations({
    currentPath,
    selectedItems,
    handleClearSelection,
    handleRefresh,
    setIsLoading,
    isSingleFile: items?.is_single_file,
    isRecycleBin: isRecycleBinView,
    isShareMode: isShareRoute,
    items,
    clipboardScopeKey: isShareRoute ? baseRoute : undefined,
  });

  // 5. Uploading files
  const canUpload = (files: File[], targetPath: string) => {
    const uploadPolicy = getAccessPolicy?.().canUpload;
    return uploadPolicy ? uploadPolicy(files, targetPath) : true;
  };
  const {
    handleUploadFiles,
    executeUpload,
    isUploadDuplicateCheckDialogOpen,
    setIsUploadDuplicateCheckDialogOpen,
    isUploadDuplicateChecking,
    uploadDuplicateItems,
    setPendingUploads
  } = useFileUpload(handleThrottledRefresh, uploadChunkSize, canUpload);

  const actionAllowed = (action: Parameters<typeof isFileActionAllowed>[1]) =>
    isFileActionAllowed(getAccessPolicy, action);

  const guardedHandleCut = () => {
    if (actionAllowed("canCut")) handleCut();
  };
  const guardedHandleCopy = () => {
    if (actionAllowed("canCopy")) handleCopy();
  };
  const guardedHandlePaste = async () => {
    if (actionAllowed("canPaste")) await handlePaste();
  };
  const guardedExecutePaste = async () => {
    if (actionAllowed("canPaste")) await executePaste();
  };
  const guardedHandleDelete = (fileName?: string | React.MouseEvent | Event) => {
    if (actionAllowed("canDelete")) handleDelete(fileName);
  };
  const guardedConfirmDelete = async () => {
    if (actionAllowed("canDelete")) await confirmDelete();
  };
  const guardedHandleRename = (fileName?: string | React.MouseEvent | Event) => {
    if (actionAllowed("canRename")) handleRename(fileName);
  };
  const guardedConfirmRename = async (newName: string) => {
    if (actionAllowed("canRename")) await confirmRename(newName);
  };
  const guardedHandleCreateFolder = () => {
    if (actionAllowed("canCreateFolder")) handleCreateFolder();
  };
  const guardedConfirmCreateFolder = async (folderName: string) => {
    if (actionAllowed("canCreateFolder")) await confirmCreateFolder(folderName);
  };
  const guardedHandleEmptyRecycleBin = (allItemNames: string[]) => {
    if (actionAllowed("canEmptyRecycleBin")) handleEmptyRecycleBin(allItemNames);
  };
  const guardedHandleDownload = (fileName?: string | React.MouseEvent | Event) => {
    if (actionAllowed("canDownload")) handleDownload(fileName);
  };
  const guardedConfirmDownloadDir = () => {
    if (actionAllowed("canDownload")) confirmDownloadDir();
  };
  const guardedHandleShare = (
    fileName?: string | React.MouseEvent | Event,
    isCurrentDir = false,
    isFile?: boolean,
  ) => {
    if (actionAllowed("canShare")) handleShare(fileName, isCurrentDir, isFile);
  };
  const guardedHandleUploadFiles = async (files: File[], targetPath: string) => {
    if (!canUpload(files, targetPath)) return;
    await handleUploadFiles(files, targetPath);
  };
  const guardedExecuteUpload = async (directFiles?: File[], directTargetPath?: string) => {
    if (directTargetPath !== undefined && !canUpload(directFiles ?? [], directTargetPath)) return;
    // With no explicit target, useFileUpload resolves its pending request and
    // invokes the same policy with the real target before starting the upload.
    await executeUpload(directFiles, directTargetPath);
  };

  // 6. Keyboard Shortcuts
  useKeyboardShortcuts({
    items: visibleItems,
    selectedItems,
    setSelectedItems,
    lastSelectedIndex,
    setLastSelectedIndex,
    selectionAnchorIndex,
    setSelectionAnchorIndex,
    handleSelectAll,
    handleClearSelection,
    handleDelete: guardedHandleDelete,
    handleFileDoubleClick
  });

  // Additional navigation handler
  const handleBack = () => {
    if (isShareRoute) {
      // Guest paths stay relative, except an actual bin-rooted share, which has
      // the explicit virtual-bin prefix and can never navigate above that bin.
      const parentPath = getGuestParentPath(currentPath, items?.is_single_file === true);
      if (parentPath === null) return;
      const search = updateGuestRecycleBinSearch(window.location.search, currentRecycleBinShare);
      void navigate(baseRoute + encodeGuestPathToUrl(parentPath, currentRecycleBinShare) + search);
      return;
    }
    if (currentPath === "/" || currentPath === shareRoot) return;
    const pathParts = currentPath.split("/").filter(Boolean);
    pathParts.pop();
    const parentPath = pathParts.length > 0 ? "/" + pathParts.join("/") : "/";
    void navigate(baseRoute + encodePathToUrl(parentPath) + window.location.search);
  };

  return {
    items,
    visibleItems,
    searchQuery,
    searchCaseSensitive,
    isSearchOpen,
    handleSearchOpen: openSearch,
    handleSearchClose: closeSearch,
    setSearchQuery,
    toggleCaseSensitive,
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
    shareRoot,
    isRecycleBinShare: currentRecycleBinShare,
    loadedBaseRoute,
    listingVersion,
    selectedItems,
    setSelectedItems,
    isSelectionMode,
    clipboardItems,
    handleClearSelection,
    handleEnterSelectionMode,
    handleSelectAll,
    handleToggleSelectAll,
    handleSelectItem,
    handleCut: guardedHandleCut,
    handleCopy: guardedHandleCopy,
    handlePaste: guardedHandlePaste,
    handleClearClipboard,
    handleDelete: guardedHandleDelete,
    handleEmptyRecycleBin: guardedHandleEmptyRecycleBin,
    confirmDelete: guardedConfirmDelete,
    isDeleteDialogOpen,
    setIsDeleteDialogOpen,
    itemsToDelete,
    handleRename: guardedHandleRename,
    confirmRename: guardedConfirmRename,
    itemToRename,
    isRenameDialogOpen,
    setIsRenameDialogOpen,
    handleCreateFolder: guardedHandleCreateFolder,
    confirmCreateFolder: guardedConfirmCreateFolder,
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
    isPropertiesLoading,
    isShareDialogOpen,
    setIsShareDialogOpen,
    itemToShare,
    itemToShareIsFile,
    handleShare: guardedHandleShare,
    handleUploadFiles: guardedHandleUploadFiles,
    executeUpload: guardedExecuteUpload,
    isUploadDuplicateCheckDialogOpen,
    setIsUploadDuplicateCheckDialogOpen,
    isUploadDuplicateChecking,
    uploadDuplicateItems,
    setPendingUploads,
    handleDownload: guardedHandleDownload,
    isDownloadDirDialogOpen,
    setIsDownloadDirDialogOpen,
    confirmDownloadDir: guardedConfirmDownloadDir,
    isDuplicateCheckDialogOpen,
    setIsDuplicateCheckDialogOpen,
    isDuplicateChecking,
    duplicateItems,
    executePaste: guardedExecutePaste,
    sortField,
    setSortField,
    sortOrder,
    setSortOrder,
    handleSortChange,
  };
}
