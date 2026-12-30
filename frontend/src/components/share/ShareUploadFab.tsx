import { Plus, FolderPlus, Upload, FolderUp } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

interface ShareUploadFabProps {
  isVisible: boolean;
  onCreateFolder: () => void;
  onChooseUploadFiles: () => void;
  onChooseUploadFolder: () => void;
}

export function ShareUploadFab({
  isVisible,
  onCreateFolder,
  onChooseUploadFiles,
  onChooseUploadFolder,
}: ShareUploadFabProps) {
  if (!isVisible) return null;

  return (
    <div className="md:hidden absolute bottom-[calc(1rem+env(safe-area-inset-bottom))] right-4 z-50">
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
          <DropdownMenuItem onClick={onChooseUploadFiles}>
            <Upload className="mr-2 h-4 w-4" />
            <span>Upload File</span>
          </DropdownMenuItem>
          <DropdownMenuItem onClick={onChooseUploadFolder}>
            <FolderUp className="mr-2 h-4 w-4" />
            <span>Upload Folder</span>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
