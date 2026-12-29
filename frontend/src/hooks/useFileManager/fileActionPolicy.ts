export interface FileActionAccessPolicy {
  canCut?: boolean;
  canCopy?: boolean;
  canPaste?: boolean;
  canRename?: boolean;
  canDelete?: boolean;
  canCreateFolder?: boolean;
  canUpload?: (files: File[], targetPath: string) => boolean;
  canDownload?: boolean;
  canShare?: boolean;
  canEmptyRecycleBin?: boolean;
}

export type FileActionPolicyGetter = () => FileActionAccessPolicy;

export function isFileActionAllowed(
  getPolicy: FileActionPolicyGetter | undefined,
  action: keyof FileActionAccessPolicy,
): boolean {
  const value = getPolicy?.()[action];
  return value !== false;
}
