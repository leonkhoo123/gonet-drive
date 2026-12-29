import { Copy, Download, Info, MoreHorizontal, Pencil, Pin, PinOff, Scissors, Share2, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

export type MobileSelectionActionMode = "owner" | "share-modify" | "share-readonly";

interface MobileSelectionActionsProps {
  mode: MobileSelectionActionMode;
  selectedCount: number;
  isRecycleBin?: boolean;
  isRecycleBinSelected?: boolean;
  selectedFolderPath?: string | null;
  isPinned?: boolean;
  onCut: () => void;
  onCopy: () => void;
  onDownload: () => void;
  onDelete: () => void;
  onRename: () => void;
  onProperties: () => void;
  onShare?: () => void;
  onTogglePin?: () => void;
}

export function MobileSelectionActions({
  mode,
  selectedCount,
  isRecycleBin = false,
  isRecycleBinSelected = false,
  selectedFolderPath = null,
  isPinned = false,
  onCut,
  onCopy,
  onDownload,
  onDelete,
  onRename,
  onProperties,
  onShare,
  onTogglePin,
}: MobileSelectionActionsProps) {
  const canModify = mode !== "share-readonly";
  const inRecycleBin = isRecycleBin || isRecycleBinSelected;
  const canRename = selectedCount === 1 && !inRecycleBin;
  const canPin = mode === "owner" && selectedCount === 1 && !!selectedFolderPath && !inRecycleBin && !!onTogglePin;
  const canShare = mode === "owner" && selectedCount === 1 && !inRecycleBin && !!onShare;

  return (
    <div
      role="toolbar"
      aria-label="Selected file actions"
      data-mobile-selection-actions
      onClick={(event) => { event.stopPropagation(); }}
      className="mobile-chrome-surface absolute inset-x-3 bottom-[calc(0.75rem+env(safe-area-inset-bottom))] z-40 flex items-stretch rounded-full border border-border/60 p-1.5 text-card-foreground md:hidden"
    >
      {canModify && !inRecycleBin && (
        <Button
          type="button"
          variant="ghost"
          className="h-14 min-w-0 flex-1 rounded-full p-0"
          onClick={onCut}
          disabled={selectedCount === 0}
          aria-label="Cut selected items"
          title="Cut"
        >
          <Scissors className="h-6 w-6" />
        </Button>
      )}

      {canModify && !inRecycleBin && (
        <Button
          type="button"
          variant="ghost"
          className="h-14 min-w-0 flex-1 rounded-full p-0"
          onClick={onCopy}
          disabled={selectedCount === 0}
          aria-label="Copy selected items"
          title="Copy"
        >
          <Copy className="h-6 w-6" />
        </Button>
      )}

      {!inRecycleBin && (
        <Button
          type="button"
          variant="ghost"
          className="h-14 min-w-0 flex-1 rounded-full p-0"
          onClick={onDownload}
          disabled={selectedCount === 0}
          aria-label="Download selected items"
          title="Download"
        >
          <Download className="h-6 w-6" />
        </Button>
      )}

      {canModify && !isRecycleBinSelected && (
        <Button
          type="button"
          variant="ghost"
          className="h-14 min-w-0 flex-1 rounded-full p-0 text-destructive hover:bg-destructive/10 hover:text-destructive"
          onClick={onDelete}
          disabled={selectedCount === 0 || isRecycleBinSelected}
          aria-label={isRecycleBin ? "Delete selected items permanently" : "Delete selected items"}
          title="Delete"
        >
          <Trash2 className="h-6 w-6" />
        </Button>
      )}

      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            className={cn(
              "h-14 min-w-0 flex-1 rounded-full p-0",
              !canModify && "text-foreground",
            )}
            aria-label="More selected item actions"
            title="More"
          >
            <MoreHorizontal className="h-6 w-6" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent side="top" align="end" sideOffset={10} className="w-52">
          {canModify && canRename && (
            <DropdownMenuItem onClick={onRename}>
              <Pencil className="mr-2 h-4 w-4" />
              <span>Rename</span>
            </DropdownMenuItem>
          )}

          {canPin && (
            <DropdownMenuItem onClick={onTogglePin}>
              {isPinned ? <PinOff className="mr-2 h-4 w-4" /> : <Pin className="mr-2 h-4 w-4" />}
              <span>{isPinned ? "Unpin" : "Pin"}</span>
            </DropdownMenuItem>
          )}

          <DropdownMenuItem disabled={selectedCount === 0} onClick={onProperties}>
            <Info className="mr-2 h-4 w-4" />
            <span>Info</span>
          </DropdownMenuItem>

          {canShare && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={onShare}>
                <Share2 className="mr-2 h-4 w-4" />
                <span>Share</span>
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
