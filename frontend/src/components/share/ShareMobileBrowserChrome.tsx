import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
  ArrowLeft,
  CheckSquare,
  Clipboard,
  Download,
  File,
  FolderOpen,
  FolderPlus,
  FolderUp,
  Info,
  LayoutGrid,
  List,
  Moon,
  RefreshCcw,
  Sun,
  Trash2,
  Upload,
  Users,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";
import { useTheme } from "@/components/theme-provider";
import { usePreferences } from "@/context/PreferencesContext";
import { encodeGuestPathToUrl, updateGuestRecycleBinSearch } from "@/utils/utils";
import {
  MobileFileBrowserChrome,
  type MobileFileSearchProps,
} from "@/components/file-browser/MobileFileBrowserChrome";
import { MobileSortMenuItems, type MobileSortProps } from "@/components/file-browser/MobileSortControl";
import { getGuestBreadcrumbSegments, getGuestParentPath } from "@/components/file-browser/paths";

interface ShareMobileBrowserChromeProps {
  currentPath: string;
  shareRoot?: string;
  serviceName?: string;
  authority: string;
  isSingleFile: boolean;
  isRecycleBin: boolean;
  isAccessDenied?: boolean;
  isFolderEmpty: boolean;
  isRefreshing: boolean;
  isHealthConnected: boolean;
  isWsConnected: boolean;
  isScrolled: boolean;
  isSelectionMode: boolean;
  selectedCount: number;
  visibleCount: number;
  allVisibleSelected: boolean;
  clipboardItemsCount: number;
  clipboardOperation: "cut" | "copy" | null;
  clipboardSourceDir?: string;
  onBack: () => void;
  onEnterSelectionMode: () => void;
  onCancelSelection: () => void;
  onToggleSelectAll: () => void;
  onRefresh: () => void;
  onCreateFolder: () => void;
  onChooseUploadFiles: () => void;
  onChooseUploadFolder: () => void;
  onPaste: () => void;
  onDownload: () => void;
  onProperties: (fileName?: string, isCurrentDir?: boolean) => void;
  sortProps: MobileSortProps;
  isSearchOpen: boolean;
  onSearchOpen: () => void;
  searchProps: MobileFileSearchProps;
  onChromeHeightChange: (height: number) => void;
}

export function ShareMobileBrowserChrome({
  currentPath,
  shareRoot,
  serviceName,
  authority,
  isSingleFile,
  isRecycleBin,
  isAccessDenied = false,
  isFolderEmpty,
  isRefreshing,
  isHealthConnected,
  isWsConnected,
  isScrolled,
  isSelectionMode,
  selectedCount,
  visibleCount,
  allVisibleSelected,
  clipboardItemsCount,
  clipboardOperation,
  clipboardSourceDir,
  onBack,
  onEnterSelectionMode,
  onCancelSelection,
  onToggleSelectAll,
  onRefresh,
  onCreateFolder,
  onChooseUploadFiles,
  onChooseUploadFolder,
  onPaste,
  onDownload,
  onProperties,
  sortProps,
  isSearchOpen,
  onSearchOpen,
  searchProps,
  onChromeHeightChange,
}: ShareMobileBrowserChromeProps) {
  const navigate = useNavigate();
  const { id } = useParams<{ id: string }>();
  const { theme, setTheme } = useTheme();
  const { viewMode, setViewMode } = usePreferences();
  const [isSystemDark, setIsSystemDark] = useState(false);
  const isNested = getGuestParentPath(currentPath, isSingleFile) !== null;
  const rootPath = "/";
  const rootLabel = isSingleFile
    ? "File Sharing"
    : isRecycleBin
      ? "Recycle Bin"
      : shareRoot
        ? (shareRoot.split("/").filter(Boolean).pop() ?? "Share Home")
        : "Share Home";
  const isDark = theme === "dark" || (theme === "system" && isSystemDark);
  const canModify = authority === "modify" && !isSingleFile && !isRecycleBin && !isAccessDenied;

  useEffect(() => {
    const mediaQuery = window.matchMedia("(prefers-color-scheme: dark)");
    setIsSystemDark(mediaQuery.matches);
    const handleChange = (event: MediaQueryListEvent) => { setIsSystemDark(event.matches); };
    mediaQuery.addEventListener("change", handleChange);
    return () => { mediaQuery.removeEventListener("change", handleChange); };
  }, []);

  const toggleTheme = () => {
    sessionStorage.setItem("share_theme_toggled", "true");
    if (theme === "system") setTheme(isSystemDark ? "light" : "dark");
    else if (theme === "dark") setTheme("light");
    else setTheme("dark");
  };

  const menuContent = (
    <>
      <DropdownMenuLabel className="font-normal">
        <div className="flex items-center gap-2 text-foreground">
          <Users className="h-4 w-4 shrink-0 text-primary" />
          <span className="truncate font-semibold">{serviceName ?? "GoNet Drive"}</span>
        </div>
        <div className="mt-1.5 flex items-center gap-2 text-xs text-muted-foreground" title={`API: ${isHealthConnected ? "Connected" : "Disconnected"}`}>
          <span className={`h-1.5 w-1.5 rounded-full ${isHealthConnected ? "bg-green-500" : "bg-red-500"}`} />
          <span>Health: {isHealthConnected ? "Connected" : "Disconnected"}</span>
        </div>
        {canModify && (
          <div className="mt-1 flex items-center gap-2 text-xs text-muted-foreground" title={`WebSocket: ${isWsConnected ? "Connected" : "Disconnected"}`}>
            <span className={`h-1.5 w-1.5 rounded-full ${isWsConnected ? "bg-green-500" : "bg-red-500"}`} />
            <span>WebSocket: {isWsConnected ? "Connected" : "Disconnected"}</span>
          </div>
        )}
      </DropdownMenuLabel>
      <DropdownMenuSeparator />

      {!isAccessDenied && (
        <DropdownMenuItem onClick={onEnterSelectionMode}>
          <CheckSquare className="mr-2 h-4 w-4" />
          <span>Select</span>
        </DropdownMenuItem>
      )}
      <DropdownMenuItem onClick={() => { setViewMode(viewMode === "list" ? "grid" : "list"); }}>
        {viewMode === "list" ? <LayoutGrid className="mr-2 h-4 w-4" /> : <List className="mr-2 h-4 w-4" />}
        <span>{viewMode === "list" ? "Grid view" : "List view"}</span>
      </DropdownMenuItem>
      <MobileSortMenuItems {...sortProps} />
      <DropdownMenuItem onClick={onRefresh}>
        <RefreshCcw className={`mr-2 h-4 w-4 ${isRefreshing ? "animate-spin" : ""}`} />
        <span>Refresh</span>
      </DropdownMenuItem>

      {canModify && (
        <>
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={onCreateFolder}>
            <FolderPlus className="mr-2 h-4 w-4" />
            <span>Create Folder</span>
          </DropdownMenuItem>
          <DropdownMenuItem onClick={onChooseUploadFiles}>
            <Upload className="mr-2 h-4 w-4" />
            <span>Upload File</span>
          </DropdownMenuItem>
          <DropdownMenuItem onClick={onChooseUploadFolder}>
            <FolderUp className="mr-2 h-4 w-4" />
            <span>Upload Folder</span>
          </DropdownMenuItem>
          {clipboardItemsCount > 0 && (
            <DropdownMenuItem
              onClick={onPaste}
              disabled={clipboardOperation === "cut" && clipboardSourceDir === currentPath}
            >
              <Clipboard className="mr-2 h-4 w-4" />
              <span>Paste ({clipboardItemsCount})</span>
            </DropdownMenuItem>
          )}
        </>
      )}

      {!isAccessDenied && (
        <>
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={() => { if (!isRecycleBin) onDownload(); }} disabled={isFolderEmpty || isRecycleBin}>
            <Download className="mr-2 h-4 w-4" />
            <span>{isSingleFile ? "Download file" : "Download All"}</span>
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => { onProperties(undefined, true); }} disabled={isSingleFile}>
            <Info className="mr-2 h-4 w-4" />
            <span>Folder info</span>
          </DropdownMenuItem>
        </>
      )}

      <DropdownMenuSeparator />
      <DropdownMenuItem onSelect={(event) => { event.preventDefault(); toggleTheme(); }}>
        {isDark ? <Moon className="mr-2 h-4 w-4" /> : <Sun className="mr-2 h-4 w-4" />}
        <span>Theme: {theme.charAt(0).toUpperCase() + theme.slice(1)}</span>
      </DropdownMenuItem>
    </>
  );

  const leftControl = isNested ? (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      className="h-11 w-11 rounded-full text-foreground"
      onClick={onBack}
      aria-label="Back to parent share folder"
      title="Back to parent folder"
    >
      <ArrowLeft className="h-5 w-5" />
    </Button>
  ) : (
    <div
      aria-hidden="true"
      className="flex h-11 w-11 items-center justify-center rounded-full text-primary"
      title={rootLabel}
    >
      {isSingleFile ? <File className="h-5 w-5" /> : isRecycleBin ? <Trash2 className="h-5 w-5" /> : <FolderOpen className="h-5 w-5" />}
    </div>
  );

  return (
    <MobileFileBrowserChrome
      isScrolled={isScrolled}
      isSelectionMode={isSelectionMode}
      selectedCount={selectedCount}
      visibleCount={visibleCount}
      allVisibleSelected={allVisibleSelected}
      onToggleSelectAll={onToggleSelectAll}
      onCancelSelection={onCancelSelection}
      leftControl={leftControl}
      rootLabel={rootLabel}
      rootIcon={isSingleFile ? <File className="text-primary" /> : isRecycleBin ? <Trash2 className="text-primary" /> : <FolderOpen className="text-primary" />}
      rootPath={rootPath}
      breadcrumbSegments={getGuestBreadcrumbSegments(currentPath)}
      onNavigate={(path) => {
        // Literal guest paths stay literal. A real bin share adds both its
        // canonical prefix and explicit query flag; ordinary paths never alias.
        if (path === "/" || (path.startsWith("/") && !path.split("/").includes(".."))) {
          const encodedPath = encodeGuestPathToUrl(path, isRecycleBin);
          const search = updateGuestRecycleBinSearch(window.location.search, isRecycleBin);
          void navigate(`/share/${id ?? ""}/home${encodedPath}${search}`);
        }
      }}
      isSearchOpen={isSearchOpen}
      onSearchOpen={onSearchOpen}
      searchProps={searchProps}
      sortProps={sortProps}
      menuContent={menuContent}
      onChromeHeightChange={onChromeHeightChange}
    />
  );
}
