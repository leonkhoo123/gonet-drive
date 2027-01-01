import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  CheckSquare,
  ChevronLeft,
  Clipboard,
  Download,
  Eye,
  EyeOff,
  House,
  Info,
  LayoutGrid,
  List,
  LogOut,
  Menu,
  Monitor,
  MonitorSmartphone,
  Moon,
  RefreshCcw,
  ScanSearch,
  Settings,
  Share2,
  Sliders,
  Sun,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { useRegisterSW } from "virtual:pwa-register/react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { getMe, logout } from "@/api/api-auth";
import { useTheme } from "@/components/theme-provider";
import { usePreferences } from "@/context/PreferencesContext";
import { encodePathToUrl } from "@/utils/utils";
import { DevicesModal } from "@/components/custom/DevicesModal";
import { VideoIntegrityModal } from "@/components/custom/VideoIntegrityModal";
import {
  MobileFileBrowserChrome,
  type MobileFileSearchProps,
} from "@/components/file-browser/MobileFileBrowserChrome";
import type { MobileSortProps } from "@/components/file-browser/MobileSortControl";
import { getOwnerBreadcrumbSegments, isOwnerRecycleBinRoot } from "@/components/file-browser/paths";

interface HomeMobileBrowserChromeProps {
  currentPath: string;
  serverName?: string;
  isFolderEmpty: boolean;
  isRefreshing: boolean;
  isScrolled: boolean;
  isSelectionMode: boolean;
  selectedCount: number;
  visibleCount: number;
  allVisibleSelected: boolean;
  clipboardItemsCount: number;
  clipboardOperation: "cut" | "copy" | null;
  clipboardSourceDir?: string;
  onToggleSidebar: () => void;
  onBack: () => void;
  onEnterSelectionMode: () => void;
  onCancelSelection: () => void;
  onToggleSelectAll: () => void;
  onRefresh: () => void;
  onPaste: () => void;
  onDownload: () => void;
  onProperties: (fileName?: string, isCurrentDir?: boolean) => void;
  onShare: (fileName?: string, isCurrentDir?: boolean, isFile?: boolean) => void;
  onEmptyRecycleBin: () => void;
  sortProps: MobileSortProps;
  isSearchOpen: boolean;
  onSearchOpen: () => void;
  searchProps: MobileFileSearchProps;
  onChromeHeightChange: (height: number) => void;
}

export function HomeMobileBrowserChrome({
  currentPath,
  serverName,
  isFolderEmpty,
  isRefreshing,
  isScrolled,
  isSelectionMode,
  selectedCount,
  visibleCount,
  allVisibleSelected,
  clipboardItemsCount,
  clipboardOperation,
  clipboardSourceDir,
  onToggleSidebar,
  onBack,
  onEnterSelectionMode,
  onCancelSelection,
  onToggleSelectAll,
  onRefresh,
  onPaste,
  onDownload,
  onProperties,
  onShare,
  onEmptyRecycleBin,
  sortProps,
  isSearchOpen,
  onSearchOpen,
  searchProps,
  onChromeHeightChange,
}: HomeMobileBrowserChromeProps) {
  const navigate = useNavigate();
  const { theme, setTheme } = useTheme();
  const { showHidden, setShowHidden, viewMode, setViewMode } = usePreferences();
  const [isAdmin, setIsAdmin] = useState(false);
  const [devicesModalOpen, setDevicesModalOpen] = useState(false);
  const [integrityModalOpen, setIntegrityModalOpen] = useState(false);
  const swRegistrationRef = useRef<ServiceWorkerRegistration | undefined>(undefined);
  const isHomeRoot = currentPath === "/";
  const isRecycleBin = currentPath === "/.cloud_delete" || currentPath.startsWith("/.cloud_delete/");
  const isRecycleBinRoot = isOwnerRecycleBinRoot(currentPath);

  const { updateServiceWorker } = useRegisterSW({
    onRegisteredSW(_swUrl, registration) {
      swRegistrationRef.current = registration;
    },
  });

  useEffect(() => {
    getMe().then((response) => { setIsAdmin(response.role === "admin"); }).catch(console.error);
  }, []);

  const toggleTheme = () => {
    if (theme === "light") setTheme("dark");
    else if (theme === "dark") setTheme("system");
    else setTheme("light");
  };

  const handleReload = async () => {
    const registration = swRegistrationRef.current;
    if (!registration) {
      window.location.reload();
      return;
    }

    try {
      const updateComplete = new Promise<void>((resolve) => {
        const timeout = setTimeout(resolve, 4000);
        const finish = () => { clearTimeout(timeout); resolve(); };
        if (registration.waiting) {
          finish();
          return;
        }
        registration.addEventListener("updatefound", () => {
          const newWorker = registration.installing;
          if (!newWorker) {
            finish();
            return;
          }
          newWorker.addEventListener("statechange", () => {
            if (newWorker.state === "installed") finish();
          });
        }, { once: true });
      });

      await registration.update();
      await updateComplete;
      if (registration.waiting) {
        await updateServiceWorker(true);
        return;
      }
    } catch (error) {
      console.error("SW update check failed:", error);
    }
    window.location.reload();
  };

  const handleLogout = async () => {
    await logout();
    toast.success("Logged Out");
    void navigate("/login");
  };

  const menuContent = (
    <>
      <DropdownMenuItem onClick={onEnterSelectionMode}>
        <CheckSquare className="mr-2 h-4 w-4" />
        <span>Select</span>
      </DropdownMenuItem>
      <DropdownMenuItem onClick={() => { setViewMode(viewMode === "list" ? "grid" : "list"); }}>
        {viewMode === "list" ? <LayoutGrid className="mr-2 h-4 w-4" /> : <List className="mr-2 h-4 w-4" />}
        <span>{viewMode === "list" ? "Grid view" : "List view"}</span>
      </DropdownMenuItem>
      <DropdownMenuItem onClick={onRefresh}>
        <RefreshCcw className={`mr-2 h-4 w-4 ${isRefreshing ? "animate-spin" : ""}`} />
        <span>Refresh</span>
      </DropdownMenuItem>

      {clipboardItemsCount > 0 && (
        <DropdownMenuItem
          onClick={() => { if (!isRecycleBin) onPaste(); }}
          disabled={isRecycleBin || (clipboardOperation === "cut" && clipboardSourceDir === currentPath)}
        >
          <Clipboard className="mr-2 h-4 w-4" />
          <span>Paste ({clipboardItemsCount})</span>
        </DropdownMenuItem>
      )}

      <DropdownMenuSeparator />
      <DropdownMenuItem onClick={() => { if (!isRecycleBin) onDownload(); }} disabled={isFolderEmpty || isRecycleBin}>
        <Download className="mr-2 h-4 w-4" />
        <span>Download All</span>
      </DropdownMenuItem>
      <DropdownMenuItem onClick={() => { onProperties(undefined, true); }}>
        <Info className="mr-2 h-4 w-4" />
        <span>Folder info</span>
      </DropdownMenuItem>
      {currentPath !== "/" && !isRecycleBin && (
        <DropdownMenuItem onClick={() => { onShare(undefined, true, false); }}>
          <Share2 className="mr-2 h-4 w-4" />
          <span>Share this folder</span>
        </DropdownMenuItem>
      )}
      {isRecycleBinRoot && (
        <DropdownMenuItem onClick={onEmptyRecycleBin} className="text-destructive focus:text-destructive">
          <Trash2 className="mr-2 h-4 w-4" />
          <span>Empty Recycle Bin</span>
        </DropdownMenuItem>
      )}
    </>
  );

  const settingsControl = isHomeRoot ? (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="h-[3.25rem] w-[3.25rem] rounded-full text-foreground"
          aria-label="Settings"
          title="Settings"
        >
          <Settings className="size-6" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        <DropdownMenuItem onSelect={(event) => { event.preventDefault(); toggleTheme(); }}>
          {theme === "light" ? <Sun className="mr-2 h-4 w-4" /> : theme === "dark" ? <Moon className="mr-2 h-4 w-4" /> : <Monitor className="mr-2 h-4 w-4" />}
          <span>Theme: {theme.charAt(0).toUpperCase() + theme.slice(1)}</span>
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => { setShowHidden(!showHidden); }}>
          {showHidden ? <Eye className="mr-2 h-4 w-4" /> : <EyeOff className="mr-2 h-4 w-4" />}
          <span>{showHidden ? "Hide Hidden Files" : "Show Hidden Files"}</span>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={() => { setDevicesModalOpen(true); }}>
          <MonitorSmartphone className="mr-2 h-4 w-4" />
          <span>Devices</span>
        </DropdownMenuItem>
        {isAdmin && (
          <DropdownMenuItem onClick={() => { void navigate("/admin"); }}>
            <Sliders className="mr-2 h-4 w-4" />
            <span>Manage Cloud</span>
          </DropdownMenuItem>
        )}
        {isAdmin && (
          <DropdownMenuItem onClick={() => { setIntegrityModalOpen(true); }}>
            <ScanSearch className="mr-2 h-4 w-4" />
            <span>Video Integrity Check</span>
          </DropdownMenuItem>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={() => { void handleReload(); }}>
          <RefreshCcw className="mr-2 h-4 w-4" />
          <span>Reload App</span>
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => { void handleLogout(); }} className="text-destructive focus:text-destructive">
          <LogOut className="mr-2 h-4 w-4" />
          <span>Log Out</span>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  ) : undefined;

  const leftControl = currentPath !== "/" ? (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      className="h-[3.25rem] w-[3.25rem] rounded-full text-foreground"
      onClick={onBack}
      aria-label="Back to parent folder"
      title="Back to parent folder"
    >
      <ChevronLeft className="size-6" />
    </Button>
  ) : (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      className="h-[3.25rem] w-[3.25rem] rounded-full text-foreground"
      onClick={onToggleSidebar}
      aria-label="Open sidebar"
      title="Open sidebar"
    >
      <Menu className="size-6" />
    </Button>
  );

  return (
    <>
      <MobileFileBrowserChrome
        isScrolled={isScrolled}
        isSelectionMode={isSelectionMode}
        selectedCount={selectedCount}
        visibleCount={visibleCount}
        allVisibleSelected={allVisibleSelected}
        onToggleSelectAll={onToggleSelectAll}
        onCancelSelection={onCancelSelection}
        leftControl={leftControl}
        serverName={currentPath === "/" ? serverName : undefined}
        rootLabel="Home"
        rootIcon={<House className="text-primary" />}
        breadcrumbSegments={getOwnerBreadcrumbSegments(currentPath)}
        onNavigate={(path) => { void navigate(`/home${encodePathToUrl(path)}`); }}
        isSearchOpen={isSearchOpen}
        onSearchOpen={onSearchOpen}
        searchProps={searchProps}
        sortProps={sortProps}
        menuContent={menuContent}
        extraRightControl={settingsControl}
        onChromeHeightChange={onChromeHeightChange}
      />
      <DevicesModal open={devicesModalOpen} onOpenChange={setDevicesModalOpen} />
      <VideoIntegrityModal open={integrityModalOpen} onOpenChange={setIntegrityModalOpen} />
    </>
  );
}
