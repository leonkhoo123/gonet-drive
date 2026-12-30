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

const mobileActionButtonClass =
  "flex h-11 w-[3.25rem] shrink-0 flex-col items-center justify-center gap-0.5 rounded-2xl px-0.5 py-0";
const mobileActionLabelClass = "whitespace-nowrap text-[10px] leading-none font-medium";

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
      className="mobile-chrome-surface absolute bottom-[calc(0.75rem+env(safe-area-inset-bottom))] left-1/2 z-40 flex h-[3.25rem] w-[calc(100%-1.5rem)] max-w-sm -translate-x-1/2 items-center justify-around gap-1 rounded-full border border-border/60 px-1 py-0.5 text-card-foreground md:hidden"
    >
      {canModify && !inRecycleBin && (
        <Button
          type="button"
          variant="ghost"
          className={mobileActionButtonClass}
          onClick={onCut}
          disabled={selectedCount === 0}
          aria-label="Cut selected items"
          title="Cut"
        >
          <Scissors className="size-5" />
          <span className={mobileActionLabelClass}>Cut</span>
        </Button>
      )}

      {canModify && !inRecycleBin && (
        <Button
          type="button"
          variant="ghost"
          className={mobileActionButtonClass}
          onClick={onCopy}
          disabled={selectedCount === 0}
          aria-label="Copy selected items"
          title="Copy"
        >
          <Copy className="size-5" />
          <span className={mobileActionLabelClass}>Copy</span>
        </Button>
      )}

      {!inRecycleBin && (
        <Button
          type="button"
          variant="ghost"
          className={mobileActionButtonClass}
          onClick={onDownload}
          disabled={selectedCount === 0}
          aria-label="Download selected items"
          title="Download"
        >
          <Download className="size-5" />
          <span className={mobileActionLabelClass}>Download</span>
        </Button>
      )}

      {canModify && !isRecycleBinSelected && (
        <Button
          type="button"
          variant="ghost"
          className={cn(
            mobileActionButtonClass,
            "text-destructive hover:bg-destructive/10 hover:text-destructive",
          )}
          onClick={onDelete}
          disabled={selectedCount === 0 || isRecycleBinSelected}
          aria-label={isRecycleBin ? "Delete selected items permanently" : "Delete selected items"}
          title="Delete"
        >
          <Trash2 className="size-5" />
          <span className={mobileActionLabelClass}>Delete</span>
        </Button>
      )}

      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            className={cn(
              mobileActionButtonClass,
              !canModify && "text-foreground",
            )}
            aria-label="More selected item actions"
            title="More"
          >
            <MoreHorizontal className="size-5" />
            <span className={mobileActionLabelClass}>More</span>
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
