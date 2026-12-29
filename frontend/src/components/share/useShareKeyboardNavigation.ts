import { useEffect } from "react";
import type { FileInterface } from "@/api/api-file";

interface UseShareKeyboardNavigationOptions {
  handleRefresh: () => Promise<void> | void;
  handleSelectAll: () => void;
  handleBack: () => void;
  isCreateFolderDialogOpen: boolean;
  isDeleteDialogOpen: boolean;
  isPropertiesDialogOpen: boolean;
  isDownloadDirDialogOpen: boolean;
  selectedVideo: FileInterface | null;
  selectedPhoto: FileInterface | null;
}

export function useShareKeyboardNavigation({
  handleRefresh,
  handleSelectAll,
  handleBack,
  isCreateFolderDialogOpen,
  isDeleteDialogOpen,
  isPropertiesDialogOpen,
  isDownloadDirDialogOpen,
  selectedVideo,
  selectedPhoto,
}: UseShareKeyboardNavigationOptions) {
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (
        target.tagName === "INPUT" ||
        target.tagName === "TEXTAREA" ||
        target.tagName === "SELECT" ||
        target.isContentEditable
      ) {
        return;
      }

      if (e.key === "F5" || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "r")) {
        e.preventDefault();
        void handleRefresh();
        return;
      }

      if (
        isCreateFolderDialogOpen ||
        isDeleteDialogOpen ||
        isPropertiesDialogOpen ||
        isDownloadDirDialogOpen ||
        !!selectedVideo ||
        !!selectedPhoto
      ) {
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "a") {
        e.preventDefault();
        handleSelectAll();
      } else if (e.key === "Backspace") {
        e.preventDefault();
        handleBack();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [
    handleRefresh,
    handleSelectAll,
    handleBack,
    isCreateFolderDialogOpen,
    isDeleteDialogOpen,
    isPropertiesDialogOpen,
    isDownloadDirDialogOpen,
    selectedVideo,
    selectedPhoto,
  ]);
}
