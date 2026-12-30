import { ArrowDown, ArrowDownUp, ArrowUp, ListFilter } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { SortField, SortOrder } from "@/hooks/useFileManager/useFileSystem";

export interface MobileSortProps {
  sortField?: SortField | null;
  sortOrder?: SortOrder;
  setSortField?: (field: SortField | null) => void;
  setSortOrder?: (order: SortOrder) => void;
}

const sortLabel = (field?: SortField | null) => {
  if (field === "size") return "Size";
  if (field === "modified") return "Modified";
  return "Name";
};

// Keep text aligned with the section labels and Default item: move the
// radio indicator to the right and use the same mobile left padding (pl-3),
// falling back to the previous pl-2 spacing on desktop.
const sortRadioItemClass =
  "pl-3 pr-8 md:pl-2 md:pr-8 [&>span:first-child]:right-2 [&>span:first-child]:left-auto";

function SortOptions({ sortField, sortOrder = "asc", setSortField, setSortOrder }: MobileSortProps) {
  return (
    <>
      <DropdownMenuLabel className="text-sm font-normal text-muted-foreground">Sort by</DropdownMenuLabel>
      <DropdownMenuRadioGroup
        value={sortField ?? "name"}
        onValueChange={(value) => { setSortField?.(value as SortField); }}
      >
        <DropdownMenuRadioItem value="name" className={sortRadioItemClass}>Name</DropdownMenuRadioItem>
        <DropdownMenuRadioItem value="size" className={sortRadioItemClass}>Size</DropdownMenuRadioItem>
        <DropdownMenuRadioItem value="modified" className={sortRadioItemClass}>Modified</DropdownMenuRadioItem>
      </DropdownMenuRadioGroup>
      <DropdownMenuSeparator />
      <DropdownMenuLabel className="text-sm font-normal text-muted-foreground">Order</DropdownMenuLabel>
      <DropdownMenuRadioGroup
        value={sortOrder}
        onValueChange={(value) => {
          setSortOrder?.(value as SortOrder);
          if (!sortField) setSortField?.("name");
        }}
      >
        <DropdownMenuRadioItem value="asc" className={sortRadioItemClass}>Ascending</DropdownMenuRadioItem>
        <DropdownMenuRadioItem value="desc" className={sortRadioItemClass}>Descending</DropdownMenuRadioItem>
      </DropdownMenuRadioGroup>
      <DropdownMenuSeparator />
      <DropdownMenuItem onClick={() => { setSortField?.(null); setSortOrder?.("asc"); }}>
        <span>Default (Name, ascending)</span>
        <ArrowDownUp className="ml-auto h-4 w-4" />
      </DropdownMenuItem>
    </>
  );
}

export function MobileSortControl(props: MobileSortProps & { disabled?: boolean; className?: string }) {
  const { sortField, sortOrder = "asc", disabled = false, className } = props;
  const trigger = (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      disabled={disabled}
      className={cn(
        "h-9 rounded-full px-3 text-sm font-normal text-muted-foreground transition-colors",
        disabled
          ? "cursor-not-allowed text-muted-foreground/50 opacity-60 grayscale hover:bg-transparent hover:text-muted-foreground/50"
          : "hover:bg-muted/40 hover:text-foreground",
      )}
      aria-label={`Sort files by ${sortLabel(sortField)}, ${sortOrder === "asc" ? "ascending" : "descending"}`}
      title="Sort files"
    >
      <ListFilter className="mr-1 h-4 w-4" />
      {sortLabel(sortField)}
      {sortOrder === "asc" ? <ArrowUp className="ml-1 h-3.5 w-3.5" /> : <ArrowDown className="ml-1 h-3.5 w-3.5" />}
    </Button>
  );

  return (
    <div className={cn("mt-0.5 flex h-9 items-center justify-end px-1", className)}>
      {disabled ? trigger : (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            {trigger}
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-56">
            <SortOptions {...props} />
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </div>
  );
}

/** Keeps sorting available from More after the compact sort row collapses. */
export function MobileSortMenuItems(props: MobileSortProps) {
  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger>
        <ArrowDownUp className="h-4 w-4" />
        <span>Sort by ({sortLabel(props.sortField)})</span>
      </DropdownMenuSubTrigger>
      <DropdownMenuSubContent className="w-56">
        <SortOptions {...props} />
      </DropdownMenuSubContent>
    </DropdownMenuSub>
  );
}
