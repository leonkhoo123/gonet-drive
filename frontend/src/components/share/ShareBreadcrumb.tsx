import { Button } from "@/components/ui/button";
import { useNavigate, useParams } from "react-router-dom";
import { RefreshCcw, ArrowLeft, MoreVertical, Info, Download, Folder, File, Users, FolderPlus } from "lucide-react";
import { encodeGuestPathToUrl, updateGuestRecycleBinSearch } from "@/utils/utils";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { getGuestBreadcrumbSegments, getGuestParentPath } from "@/components/file-browser/paths";

interface ShareBreadcrumbProps {
  currentPath: string;
  shareRoot?: string;
  isFolderEmpty?: boolean;
  isSingleFile?: boolean;
  isRecycleBin?: boolean;
  isAccessDenied?: boolean;
  onProperties?: (fileName?: string, isCurrentDir?: boolean) => void;
  onRefresh?: () => void;
  onDownload?: () => void;
  onCreateFolder?: () => void;
  authority?: string;
  isRefreshing?: boolean;
}

export default function ShareBreadcrumb({
  currentPath,
  shareRoot,
  isFolderEmpty = false,
  isSingleFile = false,
  isRecycleBin = false,
  isAccessDenied = false,
  onProperties,
  onRefresh,
  onDownload,
  onCreateFolder,
  authority,
  isRefreshing = false,
}: ShareBreadcrumbProps) {
  const navigate = useNavigate();
  const { id } = useParams<{ id: string }>();
  const breadcrumbSegments = getGuestBreadcrumbSegments(currentPath);
  const parentPath = getGuestParentPath(currentPath, isSingleFile);
  const rootPath = "/";
  const isAtRoot = currentPath === rootPath;
  const rootLabel = isSingleFile
    ? "File Sharing"
    : isRecycleBin
      ? "Recycle Bin"
      : shareRoot
        ? (shareRoot.split("/").filter(Boolean).pop() ?? "Share Home")
        : "Share Home";

  const navigateTo = (targetPath: string) => {
    const encodedPath = encodeGuestPathToUrl(targetPath, isRecycleBin);
    const search = updateGuestRecycleBinSearch(window.location.search, isRecycleBin);
    void navigate(`/share/${id ?? ''}/home${encodedPath}${search}`);
  };

  return (
    <div className="h-14 border-b flex items-center justify-between px-2 md:px-6 bg-gradient-to-r from-background via-primary/[0.02] to-background shrink-0 gap-2">
      <div className="flex items-center gap-2 overflow-hidden">
        <div className="flex items-center text-sm text-muted-foreground overflow-hidden whitespace-nowrap">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => { navigateTo(rootPath); }}
            className="p-1 h-auto bg-transparent hover:bg-transparent hover:underline text-foreground shrink-0 hidden md:inline-flex items-center gap-1 font-semibold"
          >
            {isSingleFile ? (
              <File className="h-4 w-4 text-muted-foreground" />
            ) : (
              <Folder className="h-4 w-4 text-muted-foreground" />
            )}
            {rootLabel}
            <Users className="h-3.5 w-3.5 text-muted-foreground ml-1.5" />
          </Button>
          <div className="hidden md:flex items-center">
            {breadcrumbSegments.map((segment) => (
              <span key={segment.path} className="flex items-center shrink-0">
                <span className="mx-1 text-muted-foreground/50">/</span>
                <button
                  onClick={() => { navigateTo(segment.path); }}
                  className={`hover:underline hover:text-foreground transition-colors ${segment.isHidden ? 'opacity-60' : ''}`}
                  aria-current={segment.isCurrent ? "page" : undefined}
                >
                  {segment.label}
                </button>
              </span>
            ))}
          </div>
          <div className="md:hidden flex items-center shrink-0">
            {parentPath !== null ? (
              <Button
                variant="ghost"
                size="icon"
                onClick={() => { navigateTo(parentPath); }}
                className="mr-1 h-12 w-12 md:h-8 md:w-8 text-muted-foreground hover:text-foreground shrink-0"
                aria-label="Back to parent share folder"
              >
                <ArrowLeft className="h-8 w-8 md:h-5 md:w-5" />
              </Button>
            ) : (
              <div className="mr-1 flex items-center justify-center h-12 w-12 md:h-8 md:w-8 text-muted-foreground shrink-0">
                {isSingleFile ? (
                  <File className="h-7 w-7 md:h-5 md:w-5" />
                ) : (
                  <Folder className="h-7 w-7 md:h-5 md:w-5" />
                )}
              </div>
            )}
            <div className="flex items-center gap-2">
              <span className="font-semibold text-foreground text-lg md:text-base flex items-center gap-1">
                {isAtRoot ? rootLabel : breadcrumbSegments.at(-1)?.label ?? currentPath.split("/").filter(Boolean).pop()}
                {isAtRoot && (
                  <Users className="h-4 w-4 md:h-3.5 md:w-3.5 text-muted-foreground ml-1.5" />
                )}
              </span>
            </div>
          </div>
        </div>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        {/* Mobile Action Buttons */}
        <div className="md:hidden flex items-center">
          <Button variant="ghost" size="icon" className="h-12 w-12 text-muted-foreground" onClick={onRefresh}>
            <RefreshCcw className={`h-6 w-6 ${isRefreshing ? 'animate-spin' : ''}`} />
            <span className="sr-only">Refresh</span>
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" className="h-12 w-12 text-muted-foreground">
                <MoreVertical className="h-6 w-6" />
                <span className="sr-only">More options</span>
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56">
              {authority === 'modify' && !isRecycleBin && !isSingleFile && !isAccessDenied && (
                <DropdownMenuItem onClick={() => onCreateFolder?.()}>
                  <FolderPlus className="mr-2 h-4 w-4" />
                  Create Folder
                </DropdownMenuItem>
              )}
              {!isAccessDenied && (
                <>
                  <DropdownMenuItem onClick={() => { if (!isRecycleBin) onDownload?.(); }} disabled={isFolderEmpty || isRecycleBin}>
                    <Download className="mr-2 h-4 w-4" />
                    Download All
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => onProperties?.(undefined, true)} disabled={isSingleFile}>
                    <Info className="mr-2 h-4 w-4" />
                    Info
                  </DropdownMenuItem>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
    </div>
  );
}
