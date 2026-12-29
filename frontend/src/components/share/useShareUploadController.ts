import { useCallback, useEffect, useRef, useState } from "react";
import type { ItemsResponse } from "@/api/api-file";
import { toast } from "sonner";
import { hasProtectedRecycleBinContent } from "@/components/file-browser/paths";
import type { ShareAuthority } from "./shareAccess";

interface ShareUploadIntent {
  shareId: string;
  targetPath: string;
  shareRoot: string;
  authority: string;
}

interface PendingShareUpload {
  files: File[];
  targetPath: string;
  intent: ShareUploadIntent;
}

interface UseShareUploadControllerOptions {
  shareId: string;
  authority: string | null;
  currentPath: string;
  shareRoot: string;
  items: ItemsResponse | undefined;
  error: boolean;
  isLoading: boolean;
  isSingleFile: boolean;
  isRecycleBin: boolean;
  isRecycleBinSelected: boolean;
  mutationAuthority: ShareAuthority;
  hasModifySession: boolean;
  handleUploadFiles: (files: File[], targetPath: string) => Promise<void> | void;
}

/** Retain and revalidate only uploads initiated for the same share and path. */
export function useShareUploadController({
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
}: UseShareUploadControllerOptions) {
  const [pendingUploadVersion, setPendingUploadVersion] = useState(0);
  const uploadIntentRef = useRef<ShareUploadIntent | null>(null);
  const pendingShareUploadRef = useRef<PendingShareUpload | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);

  const isProtectedOrdinaryContent = !isRecycleBin && hasProtectedRecycleBinContent(currentPath, items?.items);
  const isUnsafeUploadLocation = isSingleFile || isRecycleBin || isRecycleBinSelected || isProtectedOrdinaryContent;
  const canStartUpload =
    mutationAuthority === 'modify' &&
    items?.is_single_file === false &&
    !isUnsafeUploadLocation &&
    !error &&
    hasModifySession;

  const matchesUploadIntent = useCallback((intent: ShareUploadIntent, targetPath: string) => {
    const sameShareRoot = !intent.shareRoot || !shareRoot || intent.shareRoot === shareRoot;
    return intent.shareId === shareId &&
      intent.targetPath === targetPath &&
      targetPath === currentPath &&
      intent.authority === 'modify' &&
      authority === 'modify' &&
      sessionStorage.getItem("share_authority") === "modify" &&
      sameShareRoot;
  }, [shareId, currentPath, shareRoot, authority]);

  const rejectUpload = useCallback(() => {
    toast.error("Upload cancelled because this share or folder is no longer available");
  }, []);

  const canUpload = (files: File[], targetPath: string) => {
    if (targetPath !== currentPath || isUnsafeUploadLocation || !hasModifySession || error) return false;

    const pending = pendingShareUploadRef.current;
    const isPendingRequest = pending?.files === files && pending.targetPath === targetPath;
    if (isPendingRequest) {
      return matchesUploadIntent(pending.intent, targetPath) &&
        items?.is_single_file === false &&
        (isLoading || canStartUpload);
    }

    const intent = uploadIntentRef.current;
    if (intent?.targetPath === targetPath) {
      return matchesUploadIntent(intent, targetPath) &&
        items?.is_single_file === false &&
        (isLoading || canStartUpload);
    }

    // Every new selection creates an intent through requestShareUpload. An
    // unowned/deferred execution must never acquire fresh authority merely
    // because another share now happens to be modifiable.
    return false;
  };

  const resetFileInputs = () => {
    if (fileInputRef.current) fileInputRef.current.value = "";
    if (folderInputRef.current) folderInputRef.current.value = "";
  };

  const beginUploadSelection = () => {
    uploadIntentRef.current = null;
    if (!canStartUpload) return false;
    uploadIntentRef.current = {
      shareId,
      targetPath: currentPath,
      shareRoot,
      authority: 'modify',
    };
    return true;
  };

  const requestShareUpload = (files: File[]) => {
    if (files.length === 0) return;

    let intent = uploadIntentRef.current;
    if (!intent) {
      if (!canStartUpload) {
        rejectUpload();
        return;
      }
      intent = { shareId, targetPath: currentPath, shareRoot, authority: 'modify' };
      uploadIntentRef.current = intent;
    }

    if (!matchesUploadIntent(intent, currentPath) || isUnsafeUploadLocation || !hasModifySession) {
      uploadIntentRef.current = null;
      pendingShareUploadRef.current = null;
      rejectUpload();
      return;
    }

    if (isLoading || error) {
      // Retain an already-initiated selection. A failed refresh never uploads;
      // a later successful refresh for the same share and path revalidates it.
      pendingShareUploadRef.current = { files, targetPath: currentPath, intent };
      setPendingUploadVersion(version => version + 1);
      return;
    }

    if (!canStartUpload) {
      uploadIntentRef.current = null;
      rejectUpload();
      return;
    }
    void handleUploadFiles(files, currentPath);
  };

  const handleFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    try {
      const files = event.target.files ? Array.from(event.target.files) : [];
      if (files.length > 0) requestShareUpload(files);
    } finally {
      // Reset on every path, including rejected/unauthorized selections.
      resetFileInputs();
    }
  };

  const chooseUploadFiles = () => {
    if (beginUploadSelection()) fileInputRef.current?.click();
  };
  const chooseUploadFolder = () => {
    if (beginUploadSelection()) folderInputRef.current?.click();
  };

  // A share ID or directory change invalidates picker intents immediately.
  useEffect(() => {
    uploadIntentRef.current = null;
    pendingShareUploadRef.current = null;
  }, [shareId, currentPath]);

  // Revalidate retained selections after a refresh. Errors retain the valid
  // selection without uploading; share/path/bin/authority changes reject it.
  useEffect(() => {
    const pending = pendingShareUploadRef.current;
    if (!pending) return;

    if (!matchesUploadIntent(pending.intent, pending.targetPath) || isUnsafeUploadLocation || !hasModifySession) {
      pendingShareUploadRef.current = null;
      uploadIntentRef.current = null;
      rejectUpload();
      return;
    }
    if (isLoading || error) return;
    if (!canStartUpload) {
      pendingShareUploadRef.current = null;
      uploadIntentRef.current = null;
      rejectUpload();
      return;
    }

    pendingShareUploadRef.current = null;
    // Keep the matching intent until the upload path consumes it; clearing it
    // here would make the execution look like an unauthorized new selection.
    void handleUploadFiles(pending.files, pending.targetPath);
  }, [
    pendingUploadVersion,
    isLoading,
    error,
    shareId,
    currentPath,
    shareRoot,
    isUnsafeUploadLocation,
    hasModifySession,
    items,
    canStartUpload,
    handleUploadFiles,
    matchesUploadIntent,
    rejectUpload,
  ]);

  return {
    canUpload,
    fileInputRef,
    folderInputRef,
    handleFileChange,
    requestShareUpload,
    rejectUpload,
    chooseUploadFiles,
    chooseUploadFolder,
  };
}
