export const RECYCLE_BIN_VIRTUAL_PATH = "/.cloud_delete";

export interface BreadcrumbSegment {
  label: string;
  path: string;
  isCurrent: boolean;
  isHidden: boolean;
}

/** The actual virtual bin, never an ordinary folder named recycle_bin. */
export function isVirtualRecycleBinPath(path: string | null | undefined): boolean {
  return path === RECYCLE_BIN_VIRTUAL_PATH ||
    !!path?.startsWith(`${RECYCLE_BIN_VIRTUAL_PATH}/`);
}

/** The protected filesystem name itself, distinct from literal recycle_bin. */
export function isRecycleBinFilename(name: string | null | undefined): boolean {
  return name === ".cloud_delete";
}

/** Detect a protected component anywhere in a literal filesystem path. */
export function hasRecycleBinPathComponent(path: string | null | undefined): boolean {
  return !!path?.split("/").some(segment => segment === ".cloud_delete");
}

/** Detect a protected name in a directory listing. */
export function hasRecycleBinListingEntry(
  items: readonly { name: string }[] | null | undefined,
): boolean {
  return !!items?.some(item => isRecycleBinFilename(item.name));
}

export function hasProtectedRecycleBinContent(
  currentPath: string | null | undefined,
  items: readonly { name: string }[] | null | undefined,
): boolean {
  return hasRecycleBinPathComponent(currentPath) || hasRecycleBinListingEntry(items);
}

/** Join a displayed directory path and a literal child name. */
export function joinFilePath(currentPath: string, name: string): string {
  if (!currentPath || currentPath === "/") return `/${name}`;
  return `${currentPath.replace(/\/+$/, "")}/${name}`;
}

/**
 * Guest API and display paths stay literal and relative to the share root.
 * Bin authority comes from the backend response/share identity, never from a
 * filename such as /.cloud_delete or recycle_bin or a user-editable URL flag.
 */
export function toGuestRequestPath(path: string): string {
  return path || "/";
}

export function toGuestDisplayPath(path: string): string {
  return path || "/";
}

/** Keep virtual filesystem names verbatim, without decoding URL or query syntax. */
function getPathSegments(currentPath: string): string[] {
  const segments: string[] = [];

  for (const segment of currentPath.split("/")) {
    if (segment === "" || segment === ".") continue;
    if (segment === "..") {
      segments.pop();
    } else {
      segments.push(segment);
    }
  }

  return segments;
}

/**
 * Guest paths are already relative to the authorized share root. In particular,
 * "/" is that root; a displayed shareRoot such as "/SharedFolder" is NOT a URL
 * ancestor to prepend, compare, or remove here.
 */
export function getGuestParentPath(
  currentPath: string,
  isSingleFile = false,
): string | null {
  if (isSingleFile) return null;

  const segments = getPathSegments(currentPath);
  if (segments.length === 0) return null;

  segments.pop();
  return segments.length === 0 ? "/" : `/${segments.join("/")}`;
}

function buildBreadcrumbSegments(
  currentPath: string,
  labelRecycleBin: boolean,
): BreadcrumbSegment[] {
  const segments = getPathSegments(currentPath);

  return segments.map((segment, index) => ({
    label: labelRecycleBin && segment === ".cloud_delete" ? "Recycle Bin" : segment,
    path: `/${segments.slice(0, index + 1).join("/")}`,
    isCurrent: index === segments.length - 1,
    isHidden: segment.startsWith("."),
  }));
}

/**
 * Return guest descendants. Every filename is literal, including recycle_bin and
 * .cloud_delete. The share root label separately identifies a real bin share.
 */
export function getGuestBreadcrumbSegments(currentPath: string): BreadcrumbSegment[] {
  return buildBreadcrumbSegments(currentPath, false);
}

/** Return owner descendants, excluding "/" and retaining virtual filesystem paths. */
export function getOwnerBreadcrumbSegments(currentPath: string): BreadcrumbSegment[] {
  return buildBreadcrumbSegments(currentPath, true);
}

export function isOwnerRecycleBinRoot(currentPath: string): boolean {
  return currentPath === RECYCLE_BIN_VIRTUAL_PATH;
}

/** Unavailable or invalid counts must not be presented as an empty folder. */
export function formatFolderItemCount(count?: number): string {
  if (count === undefined || !Number.isInteger(count) || count < 0) {
    return "Unavailable";
  }

  return `${String(count)} ${count === 1 ? "item" : "items"}`;
}
