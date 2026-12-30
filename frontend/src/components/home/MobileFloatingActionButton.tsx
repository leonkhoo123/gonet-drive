import { useRef } from "react";
import { Plus, FolderPlus, Upload, FolderUp } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";

interface MobileFloatingActionButtonProps {
  isHidden: boolean;
  isRecycleBin?: boolean;
  onCreateFolder: () => void;
  onUploadFiles: (files: File[]) => Promise<void> | void;
}

export function MobileFloatingActionButton({
  isHidden,
  isRecycleBin = false,
  onCreateFolder,
  onUploadFiles,
}: MobileFloatingActionButtonProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);

  const resetInputs = () => {
    if (fileInputRef.current) fileInputRef.current.value = "";
    if (folderInputRef.current) folderInputRef.current.value = "";
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    try {
      if (!isRecycleBin && e.target.files && e.target.files.length > 0) {
        void onUploadFiles(Array.from(e.target.files));
      }
    } finally {
      // Always allow the same files to be selected again after a race.
      resetInputs();
    }
  };

  if (isHidden || isRecycleBin) return null;

  return (
    <div className="md:hidden absolute bottom-[calc(1rem+env(safe-area-inset-bottom))] right-4 z-50">
      <input
        type="file"
        multiple
        className="hidden"
        ref={fileInputRef}
        onChange={handleFileChange}
      />
      <input
        type="file"
        multiple
        className="hidden"
        ref={folderInputRef}
        {...{ webkitdirectory: "", directory: "" } as React.InputHTMLAttributes<HTMLInputElement>}
        onChange={handleFileChange}
      />
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="mobile-chrome-surface h-14 w-14 rounded-full border border-border/60 p-0 text-foreground hover:bg-muted transition-all duration-300"
            aria-label="Create or upload files"
            title="Create or upload files"
          >
            <Plus className="size-7" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" sideOffset={12}>
          <DropdownMenuItem onClick={onCreateFolder}>
            <FolderPlus className="mr-2 h-4 w-4" />
            <span>Create Folder</span>
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => { fileInputRef.current?.click(); }}>
            <Upload className="mr-2 h-4 w-4" />
            <span>Upload File</span>
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => { folderInputRef.current?.click(); }}>
            <FolderUp className="mr-2 h-4 w-4" />
            <span>Upload Folder</span>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
