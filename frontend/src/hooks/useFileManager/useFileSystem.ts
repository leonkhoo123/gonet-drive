import { useState, useEffect, useCallback, useRef } from 'react';
import { useLocation, useNavigate } from "react-router-dom";
import { fetchDirList, type ItemsResponse } from "@/api/api-file";
import { wsClient, type OperationMessage } from "@/api/wsClient";
import { usePreferences } from "@/context/PreferencesContext";
import {
  decodeGuestUrlToPath,
  decodeUrlToPath,
  getRelativeUrlPath,
  isGuestRecycleBinRoute,
} from "@/utils/utils";
import {
  hasRecycleBinListingEntry,
  hasRecycleBinPathComponent,
  isVirtualRecycleBinPath,
} from "@/components/file-browser/paths";

export type SortField = 'name' | 'size' | 'modified';
export type SortOrder = 'asc' | 'desc';

/** Compare virtual directories tolerating a missing/extra leading/trailing slash. */
const normalizeDir = (path?: string | null): string => {
  if (!path) return '/';
  const withLeading = path.startsWith('/') ? path : `/${path}`;
  return withLeading.length > 1 ? withLeading.replace(/\/+$/, '') : withLeading;
};

function decodeLocationPath(
  pathname: string,
  baseRoute: string,
  _search: string,
  stripVirtualBinPrefix: boolean,
): string {
  const rawPath = getRelativeUrlPath(pathname, baseRoute);
  return baseRoute.startsWith("/share/")
    ? decodeGuestUrlToPath(rawPath, { stripVirtualBinPrefix })
    : decodeUrlToPath(rawPath);
}

export function useFileSystem(baseRoute = "/home") {
  const location = useLocation();
  const navigate = useNavigate();
  const { showHidden } = usePreferences();
  const isShareRoute = baseRoute.startsWith("/share/");
  const initialHasRecycleBinRouteFlag = isShareRoute && isGuestRecycleBinRoute(location.search);
  const initialRoutePath = decodeLocationPath(
    location.pathname,
    baseRoute,
    location.search,
    initialHasRecycleBinRouteFlag,
  );

  const [items, setItems] = useState<ItemsResponse>();
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [error, setError] = useState<boolean>(false);
  const [currentPath, setCurrentPath] = useState<string>(initialRoutePath);
  const [shareRoot, setShareRoot] = useState<string>("");
  const [loadedBaseRoute, setLoadedBaseRoute] = useState<string>("");
  const [listingVersion, setListingVersion] = useState<number>(0);
  const [isRecycleBinShare, setIsRecycleBinShare] = useState<boolean>(false);

  const [sortField, setSortField] = useState<SortField | null>(null);
  const [sortOrder, setSortOrder] = useState<SortOrder>('asc');

  const prevPathRef = useRef<string>(initialRoutePath);
  const prevBaseRouteRef = useRef<string>(baseRoute);
  const fetchIdRef = useRef<number>(0);
  const lastRefreshTimeRef = useRef<number>(0);
  const throttledTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const currentPathRef = useRef<string>(initialRoutePath);
  currentPathRef.current = currentPath;
  const shareRootRef = useRef<string>("");
  const recycleBinShareRef = useRef<boolean>(false);
  const recycleBinRouteFlagRef = useRef<boolean>(false);
  recycleBinRouteFlagRef.current = isShareRoute && isGuestRecycleBinRoute(location.search);

  const updateShareListing = useCallback((itemsrs: ItemsResponse) => {
    if (!isShareRoute) {
      setCurrentPath(itemsrs.path);
      return;
    }

    const nextShareRoot = itemsrs.share_root ?? shareRootRef.current;
    if (itemsrs.share_root) {
      shareRootRef.current = itemsrs.share_root;
      setShareRoot(itemsrs.share_root);
    }

    // Only the API establishes bin-share identity. A literal route such as
    // /.cloud_delete never does, and an explicit ordinary share root, protected
    // listing entry, or unflagged protected route wins over is_recycle_bin.
    const hasExplicitOrdinaryShareRoot = !!nextShareRoot && !isVirtualRecycleBinPath(nextShareRoot);
    const hasProtectedEntry = hasRecycleBinListingEntry(itemsrs.items);
    const protectedRouteWithoutBinFlag =
      hasRecycleBinPathComponent(currentPathRef.current) &&
      !recycleBinRouteFlagRef.current &&
      !isVirtualRecycleBinPath(nextShareRoot);
    const responseIsRecycleBinShare =
      isVirtualRecycleBinPath(nextShareRoot) ||
      (itemsrs.is_recycle_bin === true &&
        !hasExplicitOrdinaryShareRoot &&
        !hasProtectedEntry &&
        !protectedRouteWithoutBinFlag);
    recycleBinShareRef.current = responseIsRecycleBinShare;
    setIsRecycleBinShare(responseIsRecycleBinShare);

    currentPathRef.current = itemsrs.path;
    setCurrentPath(itemsrs.path);
  }, [isShareRoute]);

  const handleSortChange = useCallback((field: SortField) => {
    if (sortField === field) {
      if (sortOrder === 'asc') {
        setSortOrder('desc');
      } else {
        setSortField(null);
        setSortOrder('asc');
      }
    } else {
      setSortField(field);
      setSortOrder('asc');
    }
  }, [sortField, sortOrder]);

  const handleRefresh = useCallback(async () => {
    if (throttledTimerRef.current !== null) {
      clearTimeout(throttledTimerRef.current);
      throttledTimerRef.current = null;
    }
    lastRefreshTimeRef.current = Date.now();

    const currentFetchId = ++fetchIdRef.current;
    setIsLoading(true);
    setError(false);
    try {
      const requestPath = currentPathRef.current;
      const [itemsrs] = await Promise.all([
        fetchDirList(requestPath, showHidden, sortField ?? undefined, sortField ? sortOrder : undefined),
        new Promise(resolve => setTimeout(resolve, 200))
      ]);
      if (currentFetchId === fetchIdRef.current) {
        setItems(itemsrs);
        updateShareListing(itemsrs);
        setLoadedBaseRoute(baseRoute);
        setListingVersion(version => version + 1);
        setIsLoading(false);
      }
    } catch (err: unknown) {
      if (currentFetchId === fetchIdRef.current) {
        const refreshError = err as { message?: string; response?: { status?: number } };
        if (!import.meta.env.PROD) {
          console.error("MyErr: ", err);
          console.error("err.message: ", refreshError.message);
          console.error(" err.response.status: ", refreshError.response?.status);
        }
        if (refreshError.response?.status === 401) {
          if (!isShareRoute) void navigate("/login");
        }
        setError(true);
        setIsLoading(false);
      }
    }
  }, [showHidden, sortField, sortOrder, navigate, baseRoute, isShareRoute, updateShareListing]);

  const THROTTLE_MS = 4000;

  const handleThrottledRefresh = useCallback((targetDir?: string) => {
    if (targetDir !== undefined && targetDir !== currentPathRef.current) return;

    const now = Date.now();
    const elapsed = now - lastRefreshTimeRef.current;

    if (elapsed >= THROTTLE_MS) {
      void handleRefresh();
    } else {
      throttledTimerRef.current ??= setTimeout(() => {
        throttledTimerRef.current = null;
        void handleRefresh();
      }, THROTTLE_MS - elapsed);
    }
  }, [handleRefresh]);

  useEffect(() => {
    const loadFiles = async () => {
      const currentFetchId = ++fetchIdRef.current;
      setIsLoading(true);
      setError(false);

      const baseRouteChanged = prevBaseRouteRef.current !== baseRoute;

      // A different share ID is a different filesystem, even when both routes
      // display "/" — never retain the previous share's root or listing. Reset
      // identity before parsing the new route so a literal /.cloud_delete in a
      // normal share cannot inherit the previous share's bin state.
      if (baseRouteChanged) {
        setItems(undefined);
        setShareRoot("");
        shareRootRef.current = "";
        setLoadedBaseRoute("");
        recycleBinShareRef.current = false;
        setIsRecycleBinShare(false);
        prevBaseRouteRef.current = baseRoute;
      }

      const routeHasRecycleBinFlag = isShareRoute && isGuestRecycleBinRoute(location.search);
      const hasExplicitOrdinaryShareRoot =
        isShareRoute && !!shareRootRef.current && !isVirtualRecycleBinPath(shareRootRef.current);
      const shouldStripVirtualBinPrefix =
        !hasExplicitOrdinaryShareRoot && (routeHasRecycleBinFlag || recycleBinShareRef.current);
      const routePath = decodeLocationPath(
        location.pathname,
        baseRoute,
        location.search,
        shouldStripVirtualBinPrefix,
      );

      if (baseRouteChanged) {
        currentPathRef.current = routePath;
        prevPathRef.current = routePath;
        setCurrentPath(routePath);
      }

      const pathChanged = routePath !== prevPathRef.current;
      if (pathChanged) {
        setItems(undefined);
        currentPathRef.current = routePath;
        setCurrentPath(routePath);
        prevPathRef.current = routePath;
      }

      try {
        const requestPath = routePath;
        const [itemsrs] = await Promise.all([
          fetchDirList(requestPath, showHidden, sortField ?? undefined, sortField ? sortOrder : undefined),
          new Promise(resolve => setTimeout(resolve, 200))
        ]);
        if (currentFetchId === fetchIdRef.current) {
          setItems(itemsrs);
          updateShareListing(itemsrs);
          setLoadedBaseRoute(baseRoute);
          setListingVersion(version => version + 1);
          setIsLoading(false);
        }
      } catch (err: unknown) {
        if (currentFetchId === fetchIdRef.current) {
          const loadError = err as { message?: string; response?: { status?: number } };
          console.error("MyErr: ", err);
          console.error("err.message: ", loadError.message);
          console.error(" err.response.status: ", loadError.response?.status);
          if (loadError.response?.status === 401) {
            if (!isShareRoute) void navigate("/login");
          }
          setError(true);
          setIsLoading(false);
        }
      }
    };

    void loadFiles();
  }, [location.pathname, location.search, showHidden, sortField, sortOrder, navigate, baseRoute, isShareRoute, updateShareListing]);

  useEffect(() => {
    const unsubscribe = wsClient.subscribe((msg: OperationMessage) => {
      if (msg.opStatus !== 'completed') return;
      // Copy/move/upload/video-edit all report the directory that changed as
      // `destDir`; refresh when the list is currently showing it.
      const sameDir =
        msg.destDir !== undefined &&
        normalizeDir(msg.destDir) === normalizeDir(currentPath);
      if (
        sameDir ||
        msg.opType === 'delete_permanent' ||
        msg.opType === 'delete'
      ) {
        void handleRefresh();
      }
    });

    return () => {
      unsubscribe();
    };
  }, [currentPath, handleRefresh]);

  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        handleThrottledRefresh();
      }
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [handleThrottledRefresh]);

  useEffect(() => {
    return () => {
      if (throttledTimerRef.current !== null) {
        clearTimeout(throttledTimerRef.current);
        throttledTimerRef.current = null;
      }
    };
  }, []);

  return {
    items,
    setItems,
    isLoading,
    setIsLoading,
    error,
    setError,
    currentPath,
    shareRoot,
    isRecycleBinShare,
    loadedBaseRoute,
    listingVersion,
    handleRefresh,
    handleThrottledRefresh,
    sortField,
    setSortField,
    sortOrder,
    setSortOrder,
    handleSortChange
  };
}
