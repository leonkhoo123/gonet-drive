import { useLayoutEffect, useRef, type ReactNode } from "react";
import { ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";

export interface MobileBreadcrumbSegment {
  label: string;
  path: string;
  isCurrent: boolean;
  isHidden?: boolean;
}

interface MobileBreadcrumbProps {
  rootLabel: string;
  rootIcon: ReactNode;
  rootPath?: string;
  segments: MobileBreadcrumbSegment[];
  onNavigate: (path: string) => void;
  isScrolled: boolean;
}

export function MobileBreadcrumb({
  rootLabel,
  rootIcon,
  rootPath = "/",
  segments,
  onNavigate,
  isScrolled,
}: MobileBreadcrumbProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const pathKey = `${rootLabel}\u0000${segments.map((segment) => `${segment.path}:${segment.label}`).join("\u0000")}`;
  const isRootCurrent = segments.length === 0;
  const showRootLabel = isRootCurrent || rootLabel.length <= 10;

  useLayoutEffect(() => {
    const scrollContainer = scrollRef.current;
    if (!scrollContainer) return;
    // Keep the current, emphasized segment visible in deeply nested folders
    // without scrolling the file list or the page itself.
    scrollContainer.scrollLeft = scrollContainer.scrollWidth;
  }, [pathKey]);

  const navigate = (path: string) => { onNavigate(path); };

  return (
    <nav
      aria-label="Current folder path"
      data-mobile-breadcrumb
      className={cn(
        "mt-1.5 min-w-0 rounded-full border bg-card/90 transition-[background-color,box-shadow,border-color] duration-200",
        isScrolled
          ? "border-border/60 bg-card/95 shadow-md backdrop-blur-md"
          : "border-border/40 shadow-none",
      )}
    >
      <div
        ref={scrollRef}
        data-mobile-breadcrumb-scroll
        className="scrollbar-hide flex min-w-0 items-center overflow-x-auto overscroll-x-contain px-1"
      >
        <button
          type="button"
          onClick={() => { navigate(rootPath); }}
          aria-current={isRootCurrent ? "page" : undefined}
          aria-label={rootLabel}
          title={rootLabel}
          className={cn(
            "sticky left-0 z-10 flex h-10 min-w-0 shrink-0 items-center gap-1.5 rounded-full px-2.5 text-sm transition-colors",
            isRootCurrent
              ? "bg-primary/10 font-semibold text-primary"
              : "bg-card/95 font-medium text-foreground hover:bg-muted",
          )}
        >
          <span className="flex h-5 w-5 shrink-0 items-center justify-center [&>svg]:h-4 [&>svg]:w-4">
            {rootIcon}
          </span>
          <span className={cn("truncate", showRootLabel ? "max-w-36" : "sr-only")}>{rootLabel}</span>
        </button>

        {segments.map((segment) => (
          <div key={segment.path} className="flex shrink-0 items-center">
            <ChevronRight className="mx-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground/60" aria-hidden="true" />
            <button
              type="button"
              onClick={() => { navigate(segment.path); }}
              aria-current={segment.isCurrent ? "page" : undefined}
              title={segment.label}
              className={cn(
                "h-10 max-w-44 truncate rounded-full px-2.5 text-sm transition-colors",
                segment.isCurrent
                  ? "bg-primary/10 font-semibold text-primary"
                  : "text-muted-foreground hover:bg-muted hover:text-foreground",
                segment.isHidden && "opacity-60",
              )}
            >
              {segment.label}
            </button>
          </div>
        ))}
      </div>
    </nav>
  );
}
