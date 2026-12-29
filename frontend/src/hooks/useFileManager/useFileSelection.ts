import { useState, useEffect, useCallback } from 'react';
import { useLocation, useNavigate } from "react-router-dom";
import { type ItemsResponse, type FileInterface } from "@/api/api-file";
import { encodeGuestPathToUrl, encodePathToUrl, updateGuestRecycleBinSearch } from "@/utils/utils";
import { useMobileViewport } from "@/hooks/useMobileViewport";
import { hasProtectedRecycleBinContent, joinFilePath } from "@/components/file-browser/paths";

export function useFileSelection(
  items: ItemsResponse | undefined, 
  currentPath: string,
  setSelectedVideo: (video: FileInterface | null) => void,
  setSelectedPhoto: (photo: FileInterface | null) => void,
  setSelectedMusic: (music: FileInterface | null) => void,
  setSelectedDocument: (document: FileInterface | null) => void,
  setSelectedPdf: (pdf: FileInterface | null) => void,
  baseRoute = "/home",
  isRecycleBinShare = false,
) {
  const location = useLocation();
  const navigate = useNavigate();
  const [selectedItems, setSelectedItems] = useState<Set<string>>(() => new Set());
  const [lastSelectedIndex, setLastSelectedIndex] = useState<number | null>(null);
  const [selectionAnchorIndex, setSelectionAnchorIndex] = useState<number | null>(null);
  // Selected items already imply selection mode. This small explicit state is
  // needed only when More > Select enters the mode with zero items selected.
  const [isExplicitSelectionMode, setIsExplicitSelectionMode] = useState(false);
  const isMobileLayout = useMobileViewport();
  const isShareRoute = baseRoute.startsWith("/share/");
  const isProtectedGuestContent =
    isShareRoute && !isRecycleBinShare && hasProtectedRecycleBinContent(currentPath, items?.items);
  const navigateToFilePath = (path: string) => {
    const encodedPath = isShareRoute
      ? encodeGuestPathToUrl(path, isRecycleBinShare)
      : encodePathToUrl(path);
    const search = isShareRoute
      ? updateGuestRecycleBinSearch(window.location.search, isRecycleBinShare)
      : window.location.search;
    void navigate(baseRoute + encodedPath + search);
  };
  const isSelectionMode = selectedItems.size > 0 || isExplicitSelectionMode;

  const handleClearSelection = useCallback(() => {
    setSelectedItems(new Set());
    setIsExplicitSelectionMode(false);
    setLastSelectedIndex(null);
    setSelectionAnchorIndex(null);
  }, []);

  const handleEnterSelectionMode = useCallback(() => {
    if (isProtectedGuestContent) return;
    setIsExplicitSelectionMode(true);
  }, [isProtectedGuestContent]);

  // Clear selections and zero-item Select mode when changing directories.
  useEffect(() => {
    handleClearSelection();
  }, [location, handleClearSelection]);

  const handleSelectAll = useCallback(() => {
    if (isProtectedGuestContent || !items?.items) return;
    const allNames = new Set(items.items.map(item => item.name));
    setSelectedItems(allNames);
  }, [items, setSelectedItems, isProtectedGuestContent]);

  const handleToggleSelectAll = useCallback(() => {
    if (isProtectedGuestContent) return;
    const visibleNames = (items?.items ?? []).map(item => item.name);
    if (visibleNames.length === 0) return;
    const allVisibleSelected = visibleNames.every(name => selectedItems.has(name));
    setIsExplicitSelectionMode(true);
    if (isMobileLayout) {
      // Mobile select-all operates on exactly the visible listing. Deselect-all
      // must reach an explicit empty selection rather than retaining stale names.
      setSelectedItems(allVisibleSelected ? new Set() : new Set(visibleNames));
      return;
    }
    // Preserve desktop's existing additive select-all behavior.
    setSelectedItems(prev => {
      const next = new Set(prev);
      for (const name of visibleNames) {
        if (allVisibleSelected) next.delete(name);
        else next.add(name);
      }
      return next;
    });
  }, [items, selectedItems, isMobileLayout, isProtectedGuestContent]);

  const handleSelectItem = useCallback((fileInfo: FileInterface, index: number) => {
    if (isProtectedGuestContent) return;
    setSelectedItems(prev => {
      const next = new Set(prev);
      if (next.has(fileInfo.name)) next.delete(fileInfo.name);
      else next.add(fileInfo.name);
      if (next.size === 0) setIsExplicitSelectionMode(false);
      setSelectionAnchorIndex(index);
      setLastSelectedIndex(index);
      return next;
    });
  }, [isProtectedGuestContent]);

  const handleFileClick = (fileInfo: FileInterface, index: number, event: React.MouseEvent) => {
    event.stopPropagation();
    if (isProtectedGuestContent) return;
    
    // On mobile layouts and touch devices, a single click/tap opens an item
    // unless they are using modifier keys. Desktop md-and-above behavior is unchanged.
    const isTouchDevice = window.matchMedia("(pointer: coarse)").matches;
    const useSimpleTap = isTouchDevice || isMobileLayout;
    
    if (useSimpleTap && !event.shiftKey && !event.ctrlKey && !event.metaKey) {
      if (isSelectionMode) {
        setSelectedItems(prev => {
          const newSet = new Set(prev);
          if (newSet.has(fileInfo.name)) {
            newSet.delete(fileInfo.name);
          } else {
            newSet.add(fileInfo.name);
          }
          if (newSet.size === 0) setIsExplicitSelectionMode(false);
          setSelectionAnchorIndex(index);
          setLastSelectedIndex(index);
          return newSet;
        });
        return;
      }

      if (fileInfo.media_type === "video") {
        setSelectedVideo(fileInfo);
      } else if (fileInfo.media_type === "music") {
        setSelectedMusic(fileInfo);
      } else if (fileInfo.media_type === "photo") {
        setSelectedPhoto(fileInfo);
      } else if (fileInfo.media_type === "text_documents") {
        setSelectedDocument(fileInfo);
      } else if (fileInfo.media_type === "pdf") {
        setSelectedPdf(fileInfo);
      } else if (fileInfo.type === "dir") {
        const newPath = joinFilePath(currentPath, fileInfo.name);
        navigateToFilePath(newPath);
      }
      return;
    }

    setSelectedItems(prev => {
      let newSet = new Set(prev);
      
      if (event.shiftKey && selectionAnchorIndex !== null && items?.items) {
        // Shift+Click: Select range and clear others
        newSet = new Set();
        const start = Math.min(selectionAnchorIndex, index);
        const end = Math.max(selectionAnchorIndex, index);
        for (let i = start; i <= end; i++) {
          newSet.add(items.items[i].name);
        }
      } else if (event.ctrlKey || event.metaKey) {
        // Ctrl+Click: Toggle selection
        if (newSet.has(fileInfo.name)) {
          newSet.delete(fileInfo.name);
        } else {
          newSet.add(fileInfo.name);
        }
        setSelectionAnchorIndex(index);
      } else {
        // Normal click: Single selection
        newSet = new Set();
        newSet.add(fileInfo.name);
        setSelectionAnchorIndex(index);
      }
      
      setLastSelectedIndex(index);
      return newSet;
    });
  };

  const handleFileContextMenu = (fileInfo: FileInterface, index: number) => {
    if (isProtectedGuestContent) return;
    setSelectedItems(prev => {
      if (prev.has(fileInfo.name)) {
        return prev;
      }
      const newSet = new Set<string>();
      newSet.add(fileInfo.name);
      setSelectionAnchorIndex(index);
      setLastSelectedIndex(index);
      return newSet;
    });
  };

  const handleFileDoubleClick = (fileInfo: FileInterface) => {
    if (isProtectedGuestContent) return;
    const isTouchDevice = window.matchMedia("(pointer: coarse)").matches;
    if (isTouchDevice || isMobileLayout) {
      // Prevent double click on touch devices to avoid triggering twice if double tap happens
      return;
    }

    if (fileInfo.media_type === "video") {
      setSelectedVideo({ ...fileInfo });
    } else if (fileInfo.media_type === "photo") {
      setSelectedPhoto({ ...fileInfo });
    }else if (fileInfo.media_type === "music") {
      setSelectedMusic({ ...fileInfo });
    } else if (fileInfo.media_type === "text_documents") {
      setSelectedDocument({ ...fileInfo });
    } else if (fileInfo.media_type === "pdf") {
      setSelectedPdf({ ...fileInfo });
    } else if (fileInfo.type === "dir") {
      const newPath = joinFilePath(currentPath, fileInfo.name);
      navigateToFilePath(newPath);
    }
  };

  return {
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
  };
}
