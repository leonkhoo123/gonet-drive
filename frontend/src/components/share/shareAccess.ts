import type { ItemsResponse } from "@/api/api-file";
import {
  hasRecycleBinListingEntry,
  isVirtualRecycleBinPath,
} from "@/components/file-browser/paths";

export type ShareAuthority = "modify" | "view";

/**
 * Mobile and other fail-closed surfaces never treat an unknown, failed, or
 * in-flight share as modifiable. A genuine directory share requires the backend
 * to have explicitly returned is_single_file === false.
 */
export function getShareEffectiveAuthority(
  authority: string | null,
  items: ItemsResponse | undefined,
  hasError = false,
  isLoading = false,
  allowDuringRefresh = false,
): ShareAuthority {
  const isKnownDirectoryShare = items?.is_single_file === false;
  return authority === "modify" && isKnownDirectoryShare && !hasError && (allowDuringRefresh || !isLoading)
    ? "modify"
    : "view";
}

/**
 * Desktop chrome may retain an already-confirmed directory-share capability
 * while a listing is refreshing or transitioning. Initial/unknown shares,
 * listing errors, view authority, and known single-file shares still fail closed.
 */
export function getShareDesktopAuthority(
  authority: string | null,
  items: ItemsResponse | undefined,
  hasError = false,
  hasConfirmedDirectoryShare = false,
): ShareAuthority {
  const isKnownDirectoryShare = items
    ? items.is_single_file === false
    : hasConfirmedDirectoryShare;
  return authority === "modify" && isKnownDirectoryShare && !hasError
    ? "modify"
    : "view";
}

export function isShareRecycleBin(
  items: ItemsResponse | undefined,
  shareRoot: string,
): boolean {
  // A literal guest path or user-editable URL flag never establishes bin
  // authority. Only the backend share identity or listing flag is accepted, and
  // an explicit ordinary share root or protected listing entry overrides it.
  const isBinShareRoot = isVirtualRecycleBinPath(shareRoot);
  const hasExplicitOrdinaryShareRoot = !!shareRoot && !isBinShareRoot;
  const hasProtectedEntry = hasRecycleBinListingEntry(items?.items);
  if (hasExplicitOrdinaryShareRoot || hasProtectedEntry) return false;
  return isBinShareRoot || items?.is_recycle_bin === true;
}
