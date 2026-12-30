import type { MouseEvent, PointerEvent, TouchEvent } from "react";
import { Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export interface MobileFileSelectionIndicatorProps {
  fileName: string;
  isSelected: boolean;
  isSelectionMode: boolean;
  viewMode: "list" | "grid";
  onSelect: (event: MouseEvent<HTMLButtonElement>) => void;
}

export function MobileFileSelectionIndicator({
  fileName,
  isSelected,
  viewMode,
  onSelect,
}: MobileFileSelectionIndicatorProps) {
  const label = `${isSelected ? "Deselect" : "Select"} ${fileName}`;
  const stopTouchPropagation = (event: TouchEvent<HTMLButtonElement>) => {
    event.stopPropagation();
  };
  const stopPointerPropagation = (event: PointerEvent<HTMLButtonElement>) => {
    event.stopPropagation();
  };

  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      className={cn(
        "z-10 size-12 shrink-0 touch-manipulation rounded-full p-0 active:scale-95 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
        viewMode === "list" && "absolute left-0 top-1/2 -translate-y-1/2",
        viewMode === "grid" && "absolute left-2 top-3 items-start justify-start",
      )}
      aria-label={label}
      title={label}
      aria-pressed={isSelected}
      onClick={(event) => {
        event.stopPropagation();
        onSelect(event);
      }}
      onContextMenu={(event) => {
        event.preventDefault();
        event.stopPropagation();
      }}
      onPointerDown={stopPointerPropagation}
      onTouchStart={stopTouchPropagation}
      onTouchEnd={stopTouchPropagation}
      onTouchMove={stopTouchPropagation}
      onTouchCancel={stopTouchPropagation}
    >
      <span
        aria-hidden="true"
        className={cn(
          "flex size-6 items-center justify-center rounded-full border-[1.5px] shadow-sm ring-2 ring-background transition-colors motion-reduce:transition-none",
          isSelected
            ? "border-primary bg-primary text-primary-foreground"
            : "border-muted-foreground/50 bg-background text-primary",
        )}
      >
        {isSelected && <Check className="size-4" strokeWidth={3} />}
      </span>
    </Button>
  );
}
