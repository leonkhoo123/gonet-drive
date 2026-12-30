import { Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useEffect, useRef } from "react";

interface FileSearchBarProps {
  query: string;
  caseSensitive: boolean;
  onQueryChange: (value: string) => void;
  onToggleCaseSensitive: () => void;
  onClose: () => void;
}

export default function FileSearchBar({
  query,
  caseSensitive,
  onQueryChange,
  onToggleCaseSensitive,
  onClose,
}: FileSearchBarProps) {
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  return (
    <div
      className="flex-1 flex items-center gap-1 min-w-0"
      onClick={(e) => { e.stopPropagation(); }}
    >
      <div className="relative flex-1 min-w-0 max-w-md">
        <Search className="absolute left-2 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground pointer-events-none" />
        <input
          ref={inputRef}
          data-file-search-input
          type="text"
          value={query}
          onChange={(e) => { onQueryChange(e.target.value); }}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.preventDefault();
              e.stopPropagation();
              onClose();
            }
          }}
          placeholder="Search this folder..."
          autoFocus
          className="w-full h-10 md:h-7 pl-7 pr-2 text-sm font-normal bg-background border rounded-md outline-none focus:ring-1 focus:ring-ring"
        />
      </div>
      <Button
        type="button"
        variant={caseSensitive ? "secondary" : "ghost"}
        size="sm"
        onMouseDown={(e) => { e.preventDefault(); }}
        onClick={() => {
          onToggleCaseSensitive();
          inputRef.current?.focus();
        }}
        className={`h-10 md:h-6 px-2 md:px-1.5 text-xs font-normal md:font-semibold ${caseSensitive ? "text-foreground" : "text-muted-foreground"}`}
        title={caseSensitive ? "Case sensitive search is ON" : "Case sensitive search is OFF"}
      >
        Aa
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        onClick={onClose}
        className="h-10 w-10 md:h-6 md:w-6 p-0 text-muted-foreground"
        title="Clear search"
      >
        <X className="h-3.5 w-3.5" />
      </Button>
    </div>
  );
}
