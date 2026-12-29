import { useLayoutEffect, useRef, type ReactNode } from "react";
import { Check, Minus, MoreVertical, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import FileSearchBar from "@/components/home/FileSearchBar";
import {
  MobileBreadcrumb,
  type MobileBreadcrumbSegment,
} from "./MobileBreadcrumb";
import { MobileSortControl, type MobileSortProps } from "./MobileSortControl";

export interface MobileFileSearchProps {
  query: string;
  caseSensitive: boolean;
  onQueryChange: (value: string) => void;
  onToggleCaseSensitive: () => void;
  onClose: () => void;
}

interface MobileFileBrowserChromeProps {
  isScrolled: boolean;
  isSelectionMode: boolean;
  selectedCount: number;
  visibleCount: number;
  allVisibleSelected: boolean;
  onToggleSelectAll: () => void;
  onCancelSelection: () => void;
  leftControl: ReactNode;
  rootLabel: string;
  rootIcon: ReactNode;
  rootPath?: string;
  breadcrumbSegments: MobileBreadcrumbSegment[];
  onNavigate: (path: string) => void;
  isSearchOpen: boolean;
  onSearchOpen: () => void;
  searchProps: MobileFileSearchProps;
  sortProps: MobileSortProps;
  menuContent: ReactNode;
  onChromeHeightChange: (height: number) => void;
}

export function MobileFileBrowserChrome({
  isScrolled,
  isSelectionMode,
  selectedCount,
  visibleCount,
  allVisibleSelected,
  onToggleSelectAll,
  onCancelSelection,
  leftControl,
  rootLabel,
  rootIcon,
  rootPath = "/",
  breadcrumbSegments,
  onNavigate,
  isSearchOpen,
  onSearchOpen,
  searchProps,
  sortProps,
  menuContent,
  onChromeHeightChange,
}: MobileFileBrowserChromeProps) {
  const headerRef = useRef<HTMLElement>(null);
  const breadcrumbKey = breadcrumbSegments.map((segment) => `${segment.path}:${segment.label}`).join("\u0000");

  useLayoutEffect(() => {
    const header = headerRef.current;
    if (!header || isScrolled) return;

    const measure = () => { onChromeHeightChange(Math.ceil(header.getBoundingClientRect().height)); };
    measure();

    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(header);
    return () => { observer.disconnect(); };
  }, [isScrolled, isSelectionMode, isSearchOpen, rootLabel, breadcrumbKey, onChromeHeightChange]);

  return (
    <header
      ref={headerRef}
      data-mobile-file-browser-header
      data-scrolled={isScrolled ? "true" : "false"}
      className="pointer-events-none absolute inset-x-0 top-0 z-30 px-2 pt-[calc(env(safe-area-inset-top)+0.375rem)] md:hidden"
    >
      <div className="pointer-events-auto min-w-0">
        <div className="flex min-w-0 items-center justify-between gap-2">
          {isSelectionMode ? (
            <>
              <div className="flex min-w-0 items-center gap-2">
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className={cn(
                    "h-11 w-11 shrink-0 rounded-full border border-border/60 bg-card",
                    isScrolled ? "shadow-md" : "shadow-none",
                  )}
                  onClick={onToggleSelectAll}
                  disabled={visibleCount === 0}
                  aria-pressed={allVisibleSelected}
                  aria-label={allVisibleSelected ? "Deselect all visible items" : "Select all visible items"}
                  title={allVisibleSelected ? "Deselect all" : "Select all"}
                >
                  <span className={cn(
                    "flex h-5 w-5 items-center justify-center rounded-full border-2",
                    allVisibleSelected || selectedCount > 0
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-muted-foreground/60 bg-background",
                  )}>
                    {allVisibleSelected ? <Check className="h-3.5 w-3.5" /> : selectedCount > 0 ? <Minus className="h-3.5 w-3.5" /> : null}
                  </span>
                </Button>
                <span
                  data-selection-count
                  className="truncate text-base font-semibold text-foreground"
                  aria-live="polite"
                >
                  {selectedCount} selected
                </span>
              </div>
              <Button
                type="button"
                variant="ghost"
                className={cn(
                  "h-11 shrink-0 rounded-full px-3 text-sm font-semibold text-foreground",
                  isScrolled && "border border-border/60 bg-card/95 shadow-md",
                )}
                onClick={onCancelSelection}
              >
                Cancel
              </Button>
            </>
          ) : (
            <>
              <div
                data-mobile-left-control
                className={cn(
                  "shrink-0 rounded-full transition-[background-color,box-shadow,border-color] duration-200",
                  isScrolled
                    ? "border border-border/60 bg-card/95 shadow-md backdrop-blur-md"
                    : "border border-transparent bg-transparent shadow-none",
                )}
              >
                {leftControl}
              </div>
              <div
                data-mobile-right-controls
                className={cn(
                  "flex shrink-0 items-center rounded-full transition-[background-color,box-shadow,border-color] duration-200",
                  isScrolled
                    ? "border border-border/60 bg-card/95 shadow-md backdrop-blur-md"
                    : "border border-transparent bg-transparent shadow-none",
                )}
              >
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="h-11 w-11 rounded-full text-foreground"
                  onClick={onSearchOpen}
                  aria-label="Search this folder"
                  title="Search this folder"
                >
                  <Search className="h-5 w-5" />
                </Button>
                <span className={cn("h-5 w-px", isScrolled ? "bg-border/70" : "bg-border/40")} aria-hidden="true" />
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="h-11 w-11 rounded-full text-foreground"
                      aria-label="More options"
                      title="More options"
                    >
                      <MoreVertical className="h-5 w-5" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-64">
                    {menuContent}
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            </>
          )}
        </div>

        <MobileBreadcrumb
          rootLabel={rootLabel}
          rootIcon={rootIcon}
          rootPath={rootPath}
          segments={breadcrumbSegments}
          onNavigate={onNavigate}
          isScrolled={isScrolled}
        />

        {isSearchOpen && !isSelectionMode ? (
          <div className={cn(
            "mt-1 rounded-xl border border-border/60 bg-card/95 px-2 py-1.5 backdrop-blur-md",
            isScrolled && "shadow-md",
          )}>
            <FileSearchBar {...searchProps} />
          </div>
        ) : !isSelectionMode && !isScrolled ? (
          <MobileSortControl {...sortProps} />
        ) : null}
      </div>
    </header>
  );
}
