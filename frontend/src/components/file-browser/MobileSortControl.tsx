import { ArrowDown, ArrowDownUp, ArrowUp, ListFilter } from "lucide-react";
import { Button } from "@/components/ui/button";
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

function SortOptions({ sortField, sortOrder = "asc", setSortField, setSortOrder }: MobileSortProps) {
  return (
    <>
      <DropdownMenuLabel className="text-xs text-muted-foreground">Sort by</DropdownMenuLabel>
      <DropdownMenuRadioGroup
        value={sortField ?? "name"}
        onValueChange={(value) => { setSortField?.(value as SortField); }}
      >
        <DropdownMenuRadioItem value="name">Name</DropdownMenuRadioItem>
        <DropdownMenuRadioItem value="size">Size</DropdownMenuRadioItem>
        <DropdownMenuRadioItem value="modified">Modified</DropdownMenuRadioItem>
      </DropdownMenuRadioGroup>
      <DropdownMenuSeparator />
      <DropdownMenuLabel className="text-xs text-muted-foreground">Order</DropdownMenuLabel>
      <DropdownMenuRadioGroup
        value={sortOrder}
        onValueChange={(value) => {
          setSortOrder?.(value as SortOrder);
          if (!sortField) setSortField?.("name");
        }}
      >
        <DropdownMenuRadioItem value="asc">Ascending</DropdownMenuRadioItem>
        <DropdownMenuRadioItem value="desc">Descending</DropdownMenuRadioItem>
      </DropdownMenuRadioGroup>
      <DropdownMenuSeparator />
      <DropdownMenuItem onClick={() => { setSortField?.(null); setSortOrder?.("asc"); }}>
        <ArrowDownUp className="mr-2 h-4 w-4" />
        Default (Name, ascending)
      </DropdownMenuItem>
    </>
  );
}

export function MobileSortControl(props: MobileSortProps) {
  const { sortField, sortOrder = "asc" } = props;

  return (
    <div className="mt-1 flex h-10 items-center justify-end px-1">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-9 rounded-md px-2 text-xs font-medium text-muted-foreground hover:bg-muted/40 hover:text-foreground"
            aria-label={`Sort files by ${sortLabel(sortField)}, ${sortOrder === "asc" ? "ascending" : "descending"}`}
            title="Sort files"
          >
            <ListFilter className="mr-1 h-4 w-4" />
            {sortLabel(sortField)}
            {sortOrder === "asc" ? <ArrowUp className="ml-1 h-3.5 w-3.5" /> : <ArrowDown className="ml-1 h-3.5 w-3.5" />}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-56">
          <SortOptions {...props} />
        </DropdownMenuContent>
      </DropdownMenu>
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
