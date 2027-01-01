import { ArrowLeft, CheckSquare, Scissors, Copy, Clipboard, Pencil, Trash2, Plus, RefreshCcw, FolderPlus, Upload, FolderUp, Download, LayoutGrid, List, Pin, PinOff, Search, Info, MoreHorizontal, Share2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useRef } from "react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { usePreferences } from "@/context/PreferencesContext";

interface HomeToolbarProps {
  currentPath: string;
  selectedItemsSize: number;
  clipboardItemsCount: number;
  clipboardOperation: 'cut' | 'copy' | null;
  clipboardSourceDir?: string;
  isFolderEmpty?: boolean;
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
  isRecycleBinSelected?: boolean;
  onEmptyRecycleBin?: () => void;
  isRefreshing?: boolean;
  selectedFolderPath: string | null;
  isPinned: boolean;
  onPinFolder: (path: string) => void;
  onUnpinFolder: (path: string) => void;
  onSearchOpen: () => void;
  onProperties?: (fileName?: string, isCurrentDir?: boolean) => void;
  onShare?: (fileName?: string, isCurrentDir?: boolean, isFile?: boolean) => void;
  selectedItemName?: string | null;
  selectedItemType?: "file" | "dir" | null;
}

export default function HomeToolbar({
  currentPath,
  selectedItemsSize,
  clipboardItemsCount,
  clipboardOperation,
  clipboardSourceDir,
  isFolderEmpty = false,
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
  isRecycleBinSelected = false,
  isRefreshing = false,
  onEmptyRecycleBin,
  selectedFolderPath,
  isPinned,
  onPinFolder,
  onUnpinFolder,
  onSearchOpen,
  onProperties,
  onShare,
  selectedItemName = null,
  selectedItemType = null,
}: HomeToolbarProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);
  const { viewMode, setViewMode } = usePreferences();

  const isRecycleBin = currentPath === '/.cloud_delete' || currentPath.startsWith('/.cloud_delete/');
  const showSelectedShare =
    selectedItemsSize === 1 &&
    !!selectedItemName &&
    !!onShare &&
    !isRecycleBin &&
    !isRecycleBinSelected &&
    selectedItemName !== ".cloud_delete";
  const showFolderShare =
    selectedItemsSize === 0 &&
    currentPath !== "/" &&
    !isRecycleBin &&
    !!onShare;

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    try {
      if (!isRecycleBin && e.target.files && e.target.files.length > 0 && onUploadFiles) {
        onUploadFiles(Array.from(e.target.files));
      }
    } finally {
      // reset input so the same files can be selected again if needed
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

      <Button variant="ghost" size="sm" onClick={onBack} disabled={currentPath === "/"} className="h-8 px-2" title="Back">
        <ArrowLeft className="h-4 w-4 md:mr-1" />
        <span className="hidden md:inline">Back</span>
      </Button>

      <div className="h-4 w-[1px] bg-border mx-1" />

      <Button variant="ghost" size="sm" onClick={onSelectAll} className="h-8 w-8 p-0" title="Select All">
        <CheckSquare className="h-4 w-4" />
      </Button>
      <Button variant="ghost" size="sm" onClick={onCut} disabled={selectedItemsSize === 0 || isRecycleBin || isRecycleBinSelected} className="h-8 w-8 p-0" title="Cut">
        <Scissors className="h-4 w-4" />
      </Button>
      <Button variant="ghost" size="sm" onClick={onCopy} disabled={selectedItemsSize === 0 || isRecycleBin || isRecycleBinSelected} className="h-8 w-8 p-0" title="Copy">
        <Copy className="h-4 w-4" />
      </Button>
      <Button variant="ghost" size="sm" onClick={onPaste} disabled={clipboardItemsCount === 0 || (clipboardOperation === 'cut' && clipboardSourceDir === currentPath) || isRecycleBin} className="h-8 w-8 p-0" title="Paste">
        <Clipboard className="h-4 w-4" />
      </Button>
      <Button variant="ghost" size="sm" onClick={onDownload} disabled={(selectedItemsSize === 0 && isFolderEmpty) || isRecycleBinSelected || isRecycleBin} className="h-8 w-8 p-0" title="Download">
        <Download className="h-4 w-4" />
      </Button>

      {selectedFolderPath && (
        <Button variant="ghost" size="sm" className="h-8 w-8 p-0"
          onClick={() => {
            if (isPinned) {
              onUnpinFolder(selectedFolderPath);
            } else {
              onPinFolder(selectedFolderPath);
            }
          }}
          title={isPinned ? "Unpin from sidebar" : "Pin to sidebar"}>
          {isPinned ? <PinOff className="h-4 w-4" /> : <Pin className="h-4 w-4" />}
        </Button>
      )}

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
          {selectedItemsSize > 0 ? (
            <>
              <DropdownMenuItem onClick={() => { onProperties?.(selectedItemName ?? undefined); }}>
                <Info className="mr-2 h-4 w-4" />
                <span>Info</span>
              </DropdownMenuItem>
              {showSelectedShare && (
                <DropdownMenuItem onClick={() => { onShare(selectedItemName, false, selectedItemType ? selectedItemType === "file" : undefined); }}>
                  <Share2 className="mr-2 h-4 w-4" />
                  <span>Share</span>
                </DropdownMenuItem>
              )}
            </>
          ) : (
            <>
              <DropdownMenuItem onClick={() => { onProperties?.(undefined, true); }}>
                <Info className="mr-2 h-4 w-4" />
                <span>Folder info</span>
              </DropdownMenuItem>
              {showFolderShare && (
                <DropdownMenuItem onClick={() => { onShare(undefined, true, false); }}>
                  <Share2 className="mr-2 h-4 w-4" />
                  <span>Share this folder</span>
                </DropdownMenuItem>
              )}
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>

      <div className="h-4 w-[1px] bg-border mx-1" />
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="sm" className="btn-raised h-8 px-2.5 rounded-lg text-foreground" title="New" disabled={isRecycleBin || isRecycleBinSelected}>
            <Plus className="h-4 w-4 md:mr-1" />
            <span className="hidden md:inline">New</span>
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start">
          <DropdownMenuItem onClick={onCreateFolder} disabled={isRecycleBin || isRecycleBinSelected}>
            <FolderPlus className="mr-2 h-4 w-4" />
            <span>Create Folder</span>
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => fileInputRef.current?.click()} disabled={isRecycleBin || isRecycleBinSelected}>
            <Upload className="mr-2 h-4 w-4" />
            <span>Upload File</span>
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => folderInputRef.current?.click()} disabled={isRecycleBin || isRecycleBinSelected}>
            <FolderUp className="mr-2 h-4 w-4" />
            <span>Upload Folder</span>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <div className="flex-1" />

      {isRecycleBin && (
        <Button variant="ghost" size="sm" onClick={onEmptyRecycleBin} className="h-8 px-2 text-red-500 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30" title="Empty Recycle Bin">
          <Trash2 className="h-4 w-4 md:mr-1" />
          <span className="hidden md:inline">Empty Recycle Bin</span>
        </Button>
      )}

      <Button
        variant="ghost"
        size="sm"
        onClick={() => { onSearchOpen(); }}
        className="h-8 w-8 p-0 text-muted-foreground"
        title="Search this folder (/)"
      >
        <Search className="h-4 w-4" />
      </Button>

      <Button
        variant="ghost"
        size="sm"
        onClick={() => { setViewMode(viewMode === 'list' ? 'grid' : 'list'); }}
        className="h-8 w-8 p-0 text-muted-foreground mr-1"
        title={viewMode === 'list' ? "Switch to Grid View" : "Switch to List View"}
      >
        {viewMode === 'list' ? <LayoutGrid className="h-4 w-4" /> : <List className="h-4 w-4" />}
      </Button>

      <Button variant="ghost" size="sm" onClick={onRefresh} className="h-8 w-8 p-0 text-muted-foreground" title="Refresh">
        <RefreshCcw className={`h-4 w-4 ${isRefreshing ? 'animate-spin' : ''}`} />
      </Button>
    </div>
  );
}
