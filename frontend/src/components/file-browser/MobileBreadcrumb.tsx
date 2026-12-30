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
        "mobile-chrome-surface mt-1.5 flex h-[3.25rem] min-w-0 items-center rounded-full border transition-[background-color,box-shadow,border-color] duration-200",
        isScrolled ? "border-border/60" : "border-border/40",
      )}
    >
      <div
        data-mobile-breadcrumb-root-group
        className="flex shrink-0 items-center pl-1"
      >
        <button
          type="button"
          data-mobile-breadcrumb-root
          onClick={() => { navigate(rootPath); }}
          aria-current={isRootCurrent ? "page" : undefined}
          aria-label={rootLabel}
          title={rootLabel}
          className={cn(
            "mobile-chrome-bg flex h-12 min-w-0 shrink-0 items-center rounded-full px-2.5 text-[15px] leading-5 transition-colors",
            isRootCurrent
              ? "gap-1.5 font-medium text-primary"
              : "font-normal text-foreground hover:bg-muted",
          )}
        >
          <span className="flex h-5 w-5 shrink-0 items-center justify-center [&>svg]:h-4 [&>svg]:w-4">
            {rootIcon}
          </span>
          {isRootCurrent ? (
            <span data-mobile-breadcrumb-root-label className="truncate max-w-36">{rootLabel}</span>
          ) : null}
        </button>
        {segments.length > 0 ? (
          <ChevronRight
            data-mobile-breadcrumb-root-separator
            className="mx-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground/60"
            aria-hidden="true"
          />
        ) : null}
      </div>

      {segments.length > 0 ? (
        <div
          ref={scrollRef}
          data-mobile-breadcrumb-scroll
          className="scrollbar-hide flex min-w-0 flex-1 items-center overflow-x-auto overscroll-x-contain pr-1"
        >
          {segments.map((segment, index) => (
            <div key={segment.path} className="flex shrink-0 items-center">
              <button
                type="button"
                onClick={() => { navigate(segment.path); }}
                aria-current={segment.isCurrent ? "page" : undefined}
                title={segment.label}
                className={cn(
                  "flex h-12 max-w-44 items-center rounded-full px-2.5 text-[15px] leading-5 transition-colors",
                  segment.isCurrent
                    ? "font-medium text-primary"
                    : "font-normal text-muted-foreground hover:bg-muted hover:text-foreground",
                  segment.isHidden && "opacity-60",
                )}
              >
                <span className="truncate">{segment.label}</span>
              </button>
              {index < segments.length - 1 ? (
                <ChevronRight className="mx-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground/60" aria-hidden="true" />
              ) : null}
            </div>
          ))}
        </div>
      ) : null}
    </nav>
  );
}
