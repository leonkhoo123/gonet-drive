import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ArrowDown, ArrowUp } from "lucide-react";
import type { SortField, SortOrder } from "@/hooks/useFileManager/useFileSystem";

interface DesktopSortByDropdownProps {
  sortField?: SortField | null;
  setSortField?: (field: SortField | null) => void;
  sortOrder?: SortOrder;
  setSortOrder?: (order: SortOrder) => void;
}

const sortLabel = (field?: SortField | null) => {
  if (field === "size") return "Size";
  if (field === "modified") return "Modified";
  return "Name";
};

export function DesktopSortByDropdown({
  sortField,
  setSortField,
  sortOrder,
  setSortOrder,
}: DesktopSortByDropdownProps) {
  return (
    <div className="flex-1 flex items-center">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <div className="text-left text-muted-foreground flex items-center cursor-pointer hover:text-foreground transition-colors group">
            Sort by: {sortLabel(sortField)}
            {sortOrder === 'asc' ? <ArrowUp className="ml-1 h-3 w-3" /> : <ArrowDown className="ml-1 h-3 w-3" />}
          </div>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-48">
          <DropdownMenuRadioGroup value={sortField ?? 'name'} onValueChange={(val) => setSortField?.(val as SortField)}>
            <DropdownMenuRadioItem value="name">Name</DropdownMenuRadioItem>
            <DropdownMenuRadioItem value="size">Size</DropdownMenuRadioItem>
            <DropdownMenuRadioItem value="modified">Modified</DropdownMenuRadioItem>
          </DropdownMenuRadioGroup>
          <DropdownMenuSeparator />
          <DropdownMenuRadioGroup value={sortOrder ?? 'asc'} onValueChange={(val) => {
            setSortOrder?.(val as SortOrder);
            if (!sortField) setSortField?.('name');
          }}>
            <DropdownMenuRadioItem value="asc">Ascending</DropdownMenuRadioItem>
            <DropdownMenuRadioItem value="desc">Descending</DropdownMenuRadioItem>
          </DropdownMenuRadioGroup>
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={() => { setSortField?.(null); setSortOrder?.('asc'); }}>
            Default (Name Asc)
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
