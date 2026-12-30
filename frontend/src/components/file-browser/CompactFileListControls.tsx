import FileSearchBar from "@/components/home/FileSearchBar";
import type { MobileFileSearchProps } from "./MobileFileBrowserChrome";
import { MobileSortControl, type MobileSortProps } from "./MobileSortControl";

interface CompactFileListControlsProps {
  isScrolled: boolean;
  isSelectionMode: boolean;
  isSearchOpen: boolean;
  searchProps: MobileFileSearchProps;
  sortProps: MobileSortProps;
}

export function CompactFileListControls({
  isScrolled,
  isSelectionMode,
  isSearchOpen,
  searchProps,
  sortProps,
}: CompactFileListControlsProps) {
  return (
    <div
      data-compact-file-controls
      className="pointer-events-none absolute inset-x-0 top-0 z-30 flex min-w-0 flex-col items-end px-2 pt-1.5"
    >
      {isSearchOpen ? (
        <div className="mobile-chrome-surface pointer-events-auto w-full max-w-md min-w-0 rounded-full border border-border/40 px-2 py-0.5 [&_input]:rounded-full">
          <FileSearchBar {...searchProps} />
        </div>
      ) : isScrolled ? null : (
        <div className="pointer-events-auto">
          <MobileSortControl {...sortProps} disabled={isSelectionMode} className="mt-0" />
        </div>
      )}
    </div>
  );
}
