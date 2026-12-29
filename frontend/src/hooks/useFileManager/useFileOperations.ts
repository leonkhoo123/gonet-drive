import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from "sonner";
import {
  copyFiles, moveFiles, deleteFiles, deletePermanentFiles,
  renameFile, createFolder, getFileProperties, downloadFiles,
  checkDuplicates,
  type DuplicateItem,
  type FileInterface,
  type ItemsResponse,
  type PropertiesResponse
} from "@/api/api-file";
import {
  hasProtectedRecycleBinContent,
  isVirtualRecycleBinPath,
  joinFilePath,
  toGuestRequestPath,
} from "@/components/file-browser/paths";

export function useFileOperations({
  currentPath,
  selectedItems,
  handleClearSelection,
  handleRefresh,
  setIsLoading,
  isSingleFile,
  isRecycleBin: isRecycleBinView = false,
  isShareMode = false,
  items,
  clipboardScopeKey,
}: {
  currentPath: string;
  selectedItems: Set<string>;
  handleClearSelection: () => void;
  handleRefresh: () => Promise<void>;
  setIsLoading: (loading: boolean) => void;
  isSingleFile?: boolean;
  isRecycleBin?: boolean;
  isShareMode?: boolean;
  items?: ItemsResponse;
  clipboardScopeKey?: string;
}) {
  const isRecycleBin = isShareMode
    ? isRecycleBinView
    : (isRecycleBinView || isVirtualRecycleBinPath(currentPath));
  const isProtectedGuestContent =
    isShareMode && !isRecycleBinView && hasProtectedRecycleBinContent(currentPath, items?.items);
  const hasRecycleBinSelection = (!isShareMode || isRecycleBinView) && selectedItems.has('.cloud_delete');
  const buildSourcePath = (name: string) => joinFilePath(currentPath, name);
  const requestPath = (path: string) => isShareMode ? toGuestRequestPath(path) : path;
  const [clipboardItems, setClipboardItems] = useState<{ items: string[], operation: 'cut' | 'copy' | null, sourceDir?: string }>({ items: [], operation: null });
  const previousClipboardScopeKeyRef = useRef(clipboardScopeKey);
  const currentScopeKeyRef = useRef(clipboardScopeKey);
  const pendingOperationScopeKeyRef = useRef(clipboardScopeKey);
  const [itemsToDelete, setItemsToDelete] = useState<Set<string> | null>(null);
  const [itemToRename, setItemToRename] = useState<string | null>(null);
  const [isCreateFolderDialogOpen, setIsCreateFolderDialogOpen] = useState(false);
  const [propertiesData, setPropertiesData] = useState<PropertiesResponse | null>(null);
  const [isPropertiesDialogOpen, setIsPropertiesDialogOpen] = useState(false);
  const [isPropertiesLoading, setIsPropertiesLoading] = useState(false);

  const [isShareDialogOpen, setIsShareDialogOpen] = useState(false);
  const [itemToShare, setItemToShare] = useState<string | null>(null);
  const [itemToShareIsFile, setItemToShareIsFile] = useState(false);
  const [isDownloadDirDialogOpen, setIsDownloadDirDialogOpen] = useState(false);
  const [isDuplicateCheckDialogOpen, setIsDuplicateCheckDialogOpen] = useState(false);
  const [isDuplicateChecking, setIsDuplicateChecking] = useState(false);
  const [duplicateItems, setDuplicateItems] = useState<DuplicateItem[]>([]);

  currentScopeKeyRef.current = clipboardScopeKey;
  const markPendingOperation = () => {
    pendingOperationScopeKeyRef.current = currentScopeKeyRef.current;
  };
  const isPendingOperationCurrent = () =>
    pendingOperationScopeKeyRef.current === currentScopeKeyRef.current;
  const isScopeCurrent = (scopeKey: string | undefined) => currentScopeKeyRef.current === scopeKey;

  // All guest operation paths are relative to one authorized share. Changing
  // the share ID invalidates clipboard, dialogs, duplicate checks, and pending
  // property requests so no stale confirmation can act on the new share.
  useEffect(() => {
    if (previousClipboardScopeKeyRef.current === clipboardScopeKey) return;
    previousClipboardScopeKeyRef.current = clipboardScopeKey;
    currentScopeKeyRef.current = clipboardScopeKey;
    setClipboardItems(previous =>
      previous.items.length === 0 && previous.operation === null
        ? previous
        : { items: [], operation: null },
    );
    setItemsToDelete(null);
    setItemToRename(null);
    setIsCreateFolderDialogOpen(false);
    setPropertiesData(null);
    setIsPropertiesDialogOpen(false);
    setIsPropertiesLoading(false);
    setIsShareDialogOpen(false);
    setItemToShare(null);
    setItemToShareIsFile(false);
    setIsDownloadDirDialogOpen(false);
    setIsDuplicateCheckDialogOpen(false);
    setIsDuplicateChecking(false);
    setDuplicateItems([]);
  }, [clipboardScopeKey]);

  const isDeleteDialogOpen = itemsToDelete !== null;
  const setIsDeleteDialogOpen = useCallback((open: boolean) => {
    if (!open) setItemsToDelete(null);
  }, []);

  const isRenameDialogOpen = itemToRename !== null;
  const setIsRenameDialogOpen = useCallback((open: boolean) => {
    if (!open) setItemToRename(null);
  }, []);

  const handleCut = () => {
    if (isProtectedGuestContent || hasRecycleBinSelection) return;
    if (selectedItems.size === 0) {
      toast.error("No items selected");
      return;
    }
    const sources = Array.from(selectedItems).map(buildSourcePath);
    setClipboardItems({ items: sources, operation: 'cut', sourceDir: currentPath });

    if (window.innerWidth >= 768) {
      toast.success(`${String(selectedItems.size)} item(s) ready to move`);
    } else {
      handleClearSelection();
    }
  };

  const handleCopy = () => {
    if (isProtectedGuestContent) return;
    if (isRecycleBin || hasRecycleBinSelection) {
      toast.error("Copy is not allowed in recycle bin");
      return;
    }
    if (selectedItems.size === 0) {
      toast.error("No items selected");
      return;
    }
    const sources = Array.from(selectedItems).map(buildSourcePath);
    setClipboardItems({ items: sources, operation: 'copy', sourceDir: currentPath });

    if (window.innerWidth >= 768) {
      toast.success(`${String(selectedItems.size)} item(s) added to clipboard`);
    } else {
      handleClearSelection();
    }
  };

  const executePaste = async () => {
    if (isProtectedGuestContent || !isPendingOperationCurrent() || clipboardItems.items.length === 0 || !clipboardItems.operation) {
      return;
    }
    const scopeKey = currentScopeKeyRef.current;

    try {
      setIsLoading(true);
      setIsDuplicateCheckDialogOpen(false);
      
      const sources = clipboardItems.items.map(requestPath);
      const destination = requestPath(currentPath);
      if (clipboardItems.operation === 'copy') {
        await copyFiles(sources, destination);
      } else {
        await moveFiles(sources, destination);
      }
      if (!isScopeCurrent(scopeKey)) return;
      setClipboardItems({ items: [], operation: null }); // Clear clipboard after successful paste
      await handleRefresh();
    } catch (error) {
      console.error("Paste failed:", error);
      toast.error("Paste operation failed");
    } finally {
      if (isScopeCurrent(scopeKey)) setIsLoading(false);
    }
  };

  const handlePaste = async () => {
    if (isProtectedGuestContent) return;
    markPendingOperation();
    if (isRecycleBin) {
      toast.error("Paste is not allowed in recycle bin");
      return;
    }
    if (clipboardItems.items.length === 0 || !clipboardItems.operation) {
      toast.error("Clipboard is empty");
      return;
    }

    const scopeKey = currentScopeKeyRef.current;
    try {
      setIsDuplicateCheckDialogOpen(true);
      setIsDuplicateChecking(true);
      setDuplicateItems([]);
      
      const startTime = Date.now();
      const res = await checkDuplicates(clipboardItems.items.map(requestPath), requestPath(currentPath));

      const elapsedTime = Date.now() - startTime;
      if (elapsedTime < 300) {
        await new Promise(resolve => setTimeout(resolve, 300 - elapsedTime));
      }
      if (!isScopeCurrent(scopeKey) || !isPendingOperationCurrent()) return;

      if (res.hasDuplicates) {
        setIsDuplicateChecking(false);
        setDuplicateItems(res.duplicates);
      } else {
        setIsDuplicateCheckDialogOpen(false);
        await executePaste();
        setTimeout(() => {
          if (isScopeCurrent(scopeKey)) setIsDuplicateChecking(false);
        }, 300);
      }
    } catch (error) {
      console.error("Check duplicates failed:", error);
      if (!isScopeCurrent(scopeKey)) return;
      toast.error("Failed to check for duplicates");
      setIsDuplicateChecking(false);
      setIsDuplicateCheckDialogOpen(false);
    }
  };

  const handleClearClipboard = () => {
    setClipboardItems({ items: [], operation: null, sourceDir: undefined });
  };

  const handleDelete = (fileName?: string | React.MouseEvent | Event) => {
    if (isProtectedGuestContent || hasRecycleBinSelection) return;
    markPendingOperation();
    if (fileName && typeof fileName === 'string') {
      setItemsToDelete(new Set([fileName]));
      return;
    }
    if (selectedItems.size === 0) return;
    setItemsToDelete(new Set(selectedItems));
  };

  const handleEmptyRecycleBin = (allItemNames: string[]) => {
    if (allItemNames.length > 0) {
      markPendingOperation();
      setItemsToDelete(new Set(allItemNames));
    } else {
      toast.info("Recycle bin is already empty");
    }
  };

  const confirmDelete = async () => {
    if (isProtectedGuestContent || !isPendingOperationCurrent() || !itemsToDelete || itemsToDelete.size === 0) return;
    const scopeKey = currentScopeKeyRef.current;
    try {
      setItemsToDelete(null); // close modal immediately
      setIsLoading(true);
      const sources = isSingleFile
        ? ["/"]
        : Array.from(itemsToDelete).map(name => requestPath(buildSourcePath(name)));
      
      if (isRecycleBin) {
        await deletePermanentFiles(sources);
      } else {
        await deleteFiles(sources);
      }
      if (!isScopeCurrent(scopeKey)) return;

      handleClearSelection();
      await handleRefresh();
    } catch (error) {
      console.error("Delete failed:", error);
      toast.error("Delete operation failed");
    } finally {
      if (isScopeCurrent(scopeKey)) setIsLoading(false);
    }
  };

  const handleRename = (fileName?: string | React.MouseEvent | Event) => {
    if (isProtectedGuestContent) return;
    if (isRecycleBin || hasRecycleBinSelection) {
      toast.error("Rename is not allowed in recycle bin");
      return;
    }
    if (fileName && typeof fileName === 'string') {
      markPendingOperation();
      setItemToRename(fileName);
      return;
    }
    if (selectedItems.size !== 1) {
      toast.error("Please select exactly one item to rename");
      return;
    }
    const oldName = Array.from(selectedItems)[0];
    markPendingOperation();
    setItemToRename(oldName);
  };

  const confirmRename = async (newName: string) => {
    if (isProtectedGuestContent || !isPendingOperationCurrent() || !itemToRename || !newName || newName === itemToRename) {
      setItemToRename(null);
      return;
    }
    const scopeKey = currentScopeKeyRef.current;

    try {
      const oldName = itemToRename;
      setItemToRename(null);
      setIsLoading(true);
      const source = isSingleFile
        ? "/"
        : requestPath(buildSourcePath(oldName));
      await renameFile(source, newName);
      if (!isScopeCurrent(scopeKey)) return;
      handleClearSelection();
      await handleRefresh();
    } catch (error) {
      console.error("Rename failed:", error);
      toast.error("Rename operation failed");
    } finally {
      if (isScopeCurrent(scopeKey)) setIsLoading(false);
    }
  };

  const handleCreateFolder = () => {
    if (isProtectedGuestContent) return;
    if (isRecycleBin) {
      toast.error("Creating folders is not allowed in recycle bin");
      return;
    }
    markPendingOperation();
    setIsCreateFolderDialogOpen(true);
  };

  const confirmCreateFolder = async (folderName: string) => {
    if (isProtectedGuestContent || !isPendingOperationCurrent() || !folderName) {
      setIsCreateFolderDialogOpen(false);
      return;
    }
    const scopeKey = currentScopeKeyRef.current;

    try {
      setIsCreateFolderDialogOpen(false);
      setIsLoading(true);
      await createFolder(requestPath(currentPath), folderName);
      if (!isScopeCurrent(scopeKey)) return;
      await handleRefresh();
    } catch (error) {
      console.error("Create folder failed:", error);
      toast.error("Create folder failed");
    } finally {
      if (isScopeCurrent(scopeKey)) setIsLoading(false);
    }
  };

  const handleDownload = (fileName?: string | React.MouseEvent | Event) => {
    if (isProtectedGuestContent) return;
    if (isRecycleBin || hasRecycleBinSelection) {
      toast.error("Download is not allowed in recycle bin");
      return;
    }

    if (isSingleFile) {
      downloadFiles(["/"]);
      return;
    }

    const targetFileName = typeof fileName === 'string' ? fileName : undefined;
    if (!targetFileName && selectedItems.size === 0) {
      markPendingOperation();
      setIsDownloadDirDialogOpen(true);
      return;
    }

    let sources: string[];
    if (targetFileName) {
      sources = [requestPath(buildSourcePath(targetFileName))];
    } else {
      sources = Array.from(selectedItems).map(name => requestPath(buildSourcePath(name)));
    }

    downloadFiles(sources);
  };

  const confirmDownloadDir = () => {
    if (isProtectedGuestContent || !isPendingOperationCurrent()) {
      setIsDownloadDirDialogOpen(false);
      return;
    }
    downloadFiles([requestPath(currentPath)]);
    setIsDownloadDirDialogOpen(false);
  };

  const handleShare = (
    fileName?: string | React.MouseEvent | Event,
    isCurrentDir = false,
    isFile?: boolean,
  ) => {
    if (isProtectedGuestContent) return;
    if (isRecycleBin || hasRecycleBinSelection) {
      toast.error("Sharing is not allowed in recycle bin");
      return;
    }

    const targetFileName = typeof fileName === 'string' ? fileName : undefined;
    if (!isCurrentDir && !targetFileName && selectedItems.size === 0) return;

    let sharePath = '';
    let resolvedIsFile = false;
    if (isCurrentDir) {
      // The current directory is always a directory, regardless of whether a
      // child happens to have the same name as its basename.
      sharePath = currentPath;
      resolvedIsFile = false;
    } else {
      const itemToFetch = targetFileName ?? Array.from(selectedItems)[0];
      if (!itemToFetch) return;
      sharePath = buildSourcePath(itemToFetch);
      const targetItem: FileInterface | undefined = (items?.items ?? []).find(item => item.name === itemToFetch);
      resolvedIsFile = isFile ?? (isSingleFile === true || targetItem?.type === 'file');
    }

    markPendingOperation();
    setItemToShare(sharePath);
    setItemToShareIsFile(resolvedIsFile);
    setIsShareDialogOpen(true);
  };

  const handleProperties = async (fileName?: string | React.MouseEvent | Event, isCurrentDir = false) => {
    if (isProtectedGuestContent) return;
    const targetFileName = typeof fileName === 'string' ? fileName : undefined;
    if (!isCurrentDir && !targetFileName && selectedItems.size === 0) return;
    
    markPendingOperation();
    const scopeKey = currentScopeKeyRef.current;
    setPropertiesData(null);
    setIsPropertiesDialogOpen(true);
    setIsPropertiesLoading(true);

    try {
      let sources: string[];
      if (isSingleFile) {
        sources = ["/"];
      } else if (isCurrentDir) {
        sources = [requestPath(currentPath)];
      } else {
        const itemsToFetch = targetFileName ? [targetFileName] : Array.from(selectedItems);
        sources = itemsToFetch.map(name => requestPath(buildSourcePath(name)));
      }
      const data = await getFileProperties(sources);
      if (!isScopeCurrent(scopeKey) || !isPendingOperationCurrent()) return;
      setPropertiesData(data);
    } catch (error) {
      console.error("Get properties failed:", error);
      if (!isScopeCurrent(scopeKey)) return;
      toast.error("Failed to get properties");
      setIsPropertiesDialogOpen(false);
    } finally {
      if (isScopeCurrent(scopeKey)) setIsPropertiesLoading(false);
    }
  };

  return {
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
  };
}
