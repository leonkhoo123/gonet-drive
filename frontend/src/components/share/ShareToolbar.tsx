import { ArrowLeft, CheckSquare, Scissors, Copy, Clipboard, Pencil, Trash2, Plus, RefreshCcw, FolderPlus, Upload, FolderUp, Download, Search, Info, MoreHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useRef } from "react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { getGuestParentPath } from "@/components/file-browser/paths";

interface ShareToolbarProps {
  currentPath: string;
  shareRoot?: string;
  selectedItemsSize: number;
  clipboardItemsCount: number;
  clipboardOperation: 'cut' | 'copy' | null;
  clipboardSourceDir?: string;
  isFolderEmpty?: boolean;
  isSingleFile?: boolean;
  isRecycleBin?: boolean;
  isAccessDenied?: boolean;
  onBack: () => void;
  onSelectAll: () => void;
  onCut: () => void;
  onCopy: () => void;
  onPaste: () => void;
  onRename: () => void;
  onDelete: () => void;
  onDownload: () => void;
  onRefresh: () => void;
  onCreateFolder: () => void;
  onUploadFiles?: (files: File[]) => void;
  onChooseUploadFiles?: () => void;
  onChooseUploadFolder?: () => void;
  isRecycleBinSelected?: boolean;
  authority: string;
  isRefreshing?: boolean;
  onSearchOpen: () => void;
  onProperties?: (fileName?: string, isCurrentDir?: boolean) => void;
  selectedItemName?: string | null;
}

export default function ShareToolbar({
  currentPath,
  selectedItemsSize,
  clipboardItemsCount,
  clipboardOperation,
  clipboardSourceDir,
  isFolderEmpty = false,
  isSingleFile = false,
  isRecycleBin: isRecycleBinView = false,
  isAccessDenied = false,
  onBack,
  onSelectAll,
  onCut,
  onCopy,
  onPaste,
  onRename,
  onDelete,
  onDownload,
  onRefresh,
  onCreateFolder,
  onUploadFiles,
  onChooseUploadFiles,
  onChooseUploadFolder,
  isRecycleBinSelected = false,
  authority,
  isRefreshing = false,
  onSearchOpen,
  onProperties,
  selectedItemName = null,
}: ShareToolbarProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);

  const isRecycleBin = isRecycleBinView;
  const parentPath = getGuestParentPath(currentPath, isSingleFile);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    try {
      if (authority === 'modify' && !isSingleFile && !isRecycleBin && !isRecycleBinSelected && !isAccessDenied && e.target.files && e.target.files.length > 0 && onUploadFiles) {
        onUploadFiles(Array.from(e.target.files));
      }
    } finally {
      // Always reset, including when authority changed while the picker was open.
      if (fileInputRef.current) fileInputRef.current.value = "";
      if (folderInputRef.current) folderInputRef.current.value = "";
    }
  };

  return (
    <div className="hidden md:flex items-center gap-1 p-2 px-4 border-b bg-gradient-to-r from-muted/5 via-primary/[0.03] to-muted/5 shrink-0 overflow-x-auto">
      <input 
        type="file" 
        multiple 
        className="hidden" 
        ref={fileInputRef} 
        onChange={handleFileChange} 
      />
      <input 
        type="file" 
        className="hidden" 
        ref={folderInputRef} 
        {...{ webkitdirectory: "", directory: "" } as React.InputHTMLAttributes<HTMLInputElement>} 
        onChange={handleFileChange} 
      />

      <Button variant="ghost" size="sm" onClick={onBack} disabled={parentPath === null} className="h-8 px-2" title="Back">
        <ArrowLeft className="h-4 w-4 md:mr-1" />
        <span className="hidden md:inline">Back</span>
      </Button>

      <div className="h-4 w-[1px] bg-border mx-1" />

      {!isAccessDenied && (
        <Button variant="ghost" size="sm" onClick={onSelectAll} className="h-8 w-8 p-0" title="Select All">
          <CheckSquare className="h-4 w-4" />
        </Button>
      )}
      {authority === 'modify' && (
        <>
          <Button variant="ghost" size="sm" onClick={onCut} disabled={selectedItemsSize === 0 || isRecycleBin || isRecycleBinSelected} className="h-8 w-8 p-0" title="Cut">
            <Scissors className="h-4 w-4" />
          </Button>
          <Button variant="ghost" size="sm" onClick={onCopy} disabled={selectedItemsSize === 0 || isRecycleBin || isRecycleBinSelected} className="h-8 w-8 p-0" title="Copy">
            <Copy className="h-4 w-4" />
          </Button>
          <Button variant="ghost" size="sm" onClick={onPaste} disabled={clipboardItemsCount === 0 || (clipboardOperation === 'cut' && clipboardSourceDir === currentPath) || isRecycleBin || isSingleFile} className="h-8 w-8 p-0" title="Paste">
            <Clipboard className="h-4 w-4" />
          </Button>
        </>
      )}
      {!isAccessDenied && (
        <Button variant="ghost" size="sm" onClick={onDownload} disabled={(selectedItemsSize === 0 && isFolderEmpty) || isRecycleBinSelected || isRecycleBin} className="h-8 w-8 p-0" title="Download">
          <Download className="h-4 w-4" />
        </Button>
      )}
      {!isAccessDenied && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="sm"
              className="h-8 w-8 p-0 text-muted-foreground"
              aria-label="More actions"
              title="More actions"
            >
              <MoreHorizontal className="h-4 w-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start">
            {authority === 'modify' && (
              <>
                <DropdownMenuItem
                  onClick={onRename}
                  disabled={selectedItemsSize !== 1 || isRecycleBin || isRecycleBinSelected}
                >
                  <Pencil className="mr-2 h-4 w-4" />
                  <span>Rename</span>
                </DropdownMenuItem>
                <DropdownMenuItem
                  onClick={onDelete}
                  disabled={selectedItemsSize === 0 || isRecycleBinSelected}
                  className="text-red-500 focus:text-red-600 dark:focus:text-red-400"
                >
                  <Trash2 className="mr-2 h-4 w-4" />
                  <span>Delete</span>
                </DropdownMenuItem>
                <DropdownMenuSeparator />
              </>
            )}
            {selectedItemsSize > 0 ? (
              <DropdownMenuItem onClick={() => { onProperties?.(selectedItemName ?? undefined); }}>
                <Info className="mr-2 h-4 w-4" />
                <span>Info</span>
              </DropdownMenuItem>
            ) : (
              <DropdownMenuItem onClick={() => { onProperties?.(undefined, true); }} disabled={isSingleFile}>
                <Info className="mr-2 h-4 w-4" />
                <span>Folder info</span>
              </DropdownMenuItem>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      )}

      {authority === 'modify' && (
        <>
          <div className="h-4 w-[1px] bg-border mx-1" />
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="sm" className="btn-raised h-8 px-2.5 rounded-lg text-foreground" title="New" disabled={isSingleFile || isRecycleBin || isRecycleBinSelected}>
                <Plus className="h-4 w-4 md:mr-1" />
                <span className="hidden md:inline">New</span>
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">
              <DropdownMenuItem onClick={onCreateFolder} disabled={isRecycleBin || isRecycleBinSelected}>
                <FolderPlus className="mr-2 h-4 w-4" />
                <span>Create Folder</span>
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => { if (onChooseUploadFiles) onChooseUploadFiles(); else fileInputRef.current?.click(); }} disabled={isRecycleBin || isRecycleBinSelected}>
                <Upload className="mr-2 h-4 w-4" />
                <span>Upload File</span>
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => { if (onChooseUploadFolder) onChooseUploadFolder(); else folderInputRef.current?.click(); }} disabled={isRecycleBin || isRecycleBinSelected}>
                <FolderUp className="mr-2 h-4 w-4" />
                <span>Upload Folder</span>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </>
      )}

      <div className="flex-1" />

      <Button variant="ghost" size="sm" onClick={() => { onSearchOpen(); }} className="h-8 w-8 p-0 text-muted-foreground" title="Search this folder (/)">
        <Search className="h-4 w-4" />
      </Button>

      <Button variant="ghost" size="sm" onClick={onRefresh} className="h-8 w-8 p-0 text-muted-foreground" title="Refresh">
        <RefreshCcw className={`h-4 w-4 ${isRefreshing ? 'animate-spin' : ''}`} />
      </Button>
    </div>
  );
}
