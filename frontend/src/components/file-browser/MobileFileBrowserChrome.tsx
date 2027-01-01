import { useLayoutEffect, useRef, type ReactNode } from "react";
import { Check, MoreVertical, Search } from "lucide-react";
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
  serverName?: string;
  serverNameClassName?: string;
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
  extraRightControl?: ReactNode;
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
  serverName,
  serverNameClassName = "text-lg",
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
  extraRightControl,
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
      <div
        aria-hidden="true"
        className={cn(
          "mobile-top-fade pointer-events-none absolute inset-x-0 top-0 -z-10 transition-opacity duration-200",
          isScrolled ? "opacity-100" : "opacity-0",
          isSearchOpen && !isSelectionMode
            ? "h-[calc(100%-3.75rem+1.5rem)]"
            : "h-[calc(100%+1.5rem)]",
        )}
      />
      <div className="pointer-events-auto min-w-0">
        <div className="flex min-w-0 items-center justify-between gap-2">
          {isSelectionMode ? (
            <>
              <div
                className={cn(
                  "mobile-chrome-surface flex min-h-[3.25rem] min-w-0 items-center gap-1 rounded-full border pl-1",
                  isScrolled ? "border-border/60" : "border-border/40",
                )}
              >
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="h-12 w-12 shrink-0 rounded-full text-foreground"
                  onClick={onToggleSelectAll}
                  disabled={visibleCount === 0}
                  aria-pressed={allVisibleSelected}
                  aria-label={allVisibleSelected ? "Deselect all visible items" : "Select all visible items"}
                  title={allVisibleSelected ? "Deselect all" : "Select all"}
                >
                  <span className={cn(
                    "flex h-6 w-6 items-center justify-center rounded-full border-[1.5px]",
                    allVisibleSelected
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-muted-foreground/50 bg-background",
                  )}>
                    {allVisibleSelected ? <Check className="h-4 w-4" /> : null}
                  </span>
                </Button>
                <span
                  data-selection-count
                  className="min-w-0 truncate pr-4 text-base font-normal leading-6 text-foreground"
                  aria-live="polite"
                >
                  {isScrolled ? String(selectedCount) : `${String(selectedCount)} selected`}
                </span>
              </div>
              <Button
                type="button"
                variant="ghost"
                className={cn(
                  "h-[3.25rem] shrink-0 rounded-full px-4 text-base font-normal text-foreground",
                  isScrolled && "mobile-chrome-surface border border-border/60",
                )}
                onClick={onCancelSelection}
              >
                Cancel
              </Button>
            </>
          ) : (
            <>
              <div className="flex min-w-0 flex-1 items-center gap-2">
                <div
                  data-mobile-left-control
                  className={cn(
                    "shrink-0 rounded-full transition-[background-color,box-shadow,border-color] duration-200",
                    isScrolled
                      ? "mobile-chrome-surface border border-border/60"
                      : "border border-transparent bg-transparent shadow-none",
                  )}
                >
                  {leftControl}
                </div>
                {!isScrolled && serverName && (
                  <span
                    data-mobile-server-name
                    className={cn("min-w-0 truncate font-semibold text-foreground", serverNameClassName)}
                    title={serverName}
                  >
                    {serverName}
                  </span>
                )}
              </div>
              <div
                data-mobile-right-controls
                className={cn(
                  "flex shrink-0 items-center rounded-full transition-[background-color,box-shadow,border-color] duration-200",
                  isScrolled
                    ? "mobile-chrome-surface border border-border/60"
                    : "border border-transparent bg-transparent shadow-none",
                )}
              >
                {extraRightControl}
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="h-[3.25rem] w-[3.25rem] rounded-full text-foreground"
                  onClick={onSearchOpen}
                  aria-label="Search this folder"
                  title="Search this folder"
                >
                  <Search className="size-6" />
                </Button>
                <span className={cn("h-5 w-px", isScrolled ? "bg-border/70" : "bg-border/40")} aria-hidden="true" />
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="h-[3.25rem] w-[3.25rem] rounded-full text-foreground"
                      aria-label="More options"
                      title="More options"
                    >
                      <MoreVertical className="size-6" />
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
          <div
            className={cn(
              "mobile-chrome-surface mt-1.5 mb-2 min-w-0 rounded-full border px-2 py-1.5 transition-[background-color,box-shadow,border-color] duration-200 [&_input]:rounded-full",
              isScrolled ? "border-border/60" : "border-border/40",
            )}
          >
            <FileSearchBar {...searchProps} />
          </div>
        ) : !isScrolled ? (
          <MobileSortControl {...sortProps} disabled={isSelectionMode} />
        ) : null}
      </div>
    </header>
  );
}
