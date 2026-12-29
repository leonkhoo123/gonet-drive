import { Clipboard, X } from "lucide-react";
import { Button } from "@/components/ui/button";

interface MobileClipboardToastProps {
  clipboardItemsCount: number;
  operation: "copy" | "cut" | null;
  sourceDir: string | null | undefined;
  currentPath: string;
  onPaste: () => Promise<void> | void;
  onClearClipboard: () => void;
  isSelectionMode?: boolean;
  isRecycleBin?: boolean;
}

export function MobileClipboardToast({
  clipboardItemsCount,
  operation,
  sourceDir,
  currentPath,
  onPaste,
  onClearClipboard,
  isSelectionMode = false,
  isRecycleBin = false,
}: MobileClipboardToastProps) {
  if (clipboardItemsCount === 0) return null;

  const pasteDisabled = isRecycleBin || (operation === 'cut' && sourceDir === currentPath);

  return (
    <div
      className={`md:hidden absolute ${isSelectionMode ? "bottom-[calc(6.25rem+env(safe-area-inset-bottom))]" : "bottom-[calc(1rem+env(safe-area-inset-bottom))]"} left-1/2 -translate-x-1/2 z-50 flex w-max max-w-[calc(100%-1.5rem)] items-center gap-1.5 sm:gap-3 bg-popover text-popover-foreground border border-border/50 p-2 pl-3 sm:pl-4 rounded-full shadow-lg`}
    >
      <div className="flex min-w-0 items-center gap-1.5 sm:gap-2">
        <Clipboard className="h-5 w-5 shrink-0 text-muted-foreground" />
        <span className="truncate text-sm sm:text-base font-medium">
          {clipboardItemsCount} item(s) {operation === 'cut' ? 'cut' : 'copied'}
        </span>
      </div>
      <div className="h-5 w-[1px] bg-border mx-0.5 sm:mx-1 shrink-0" />
      <Button
        size="sm"
        variant="default"
        className="h-9 shrink-0 px-4 sm:px-6 text-sm rounded-full font-medium"
        onClick={(e) => {
          e.stopPropagation();
          if (!pasteDisabled) void onPaste();
        }}
        disabled={pasteDisabled}
      >
        Paste
      </Button>
      <button
        type="button"
        aria-label="Clear clipboard"
        className="p-2 rounded-full hover:bg-muted text-muted-foreground hover:text-foreground transition-colors"
        onClick={(e) => {
          e.stopPropagation();
          onClearClipboard();
        }}
      >
        <X className="w-5 h-5" />
      </button>
    </div>
  );
}
