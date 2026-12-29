import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  createFolder,
  deleteFiles,
  deletePermanentFiles,
  downloadFiles,
  renameFile,
  type ItemsResponse,
} from "@/api/api-file";
import { useFileOperations } from "./useFileOperations";

vi.mock("@/api/api-file", () => ({
  copyFiles: vi.fn(),
  moveFiles: vi.fn(),
  deleteFiles: vi.fn(),
  deletePermanentFiles: vi.fn(),
  renameFile: vi.fn(),
  createFolder: vi.fn(),
  getFileProperties: vi.fn(),
  downloadFiles: vi.fn(),
  checkDuplicates: vi.fn(),
}));

vi.mock("sonner", () => ({
  toast: { error: vi.fn(), success: vi.fn(), info: vi.fn() },
}));

beforeEach(() => {
  vi.clearAllMocks();
});

function renderOperations({
  isRecycleBin = false,
  isSingleFile,
  isShareMode = false,
  currentPath = "/",
  selectedItems = new Set(["deleted.txt"]),
  items,
}: {
  isRecycleBin?: boolean;
  isSingleFile?: boolean;
  isShareMode?: boolean;
  currentPath?: string;
  selectedItems?: Set<string>;
  items?: ItemsResponse;
} = {}) {
  const handleClearSelection = vi.fn();
  const handleRefresh = vi.fn(() => Promise.resolve());
  const setIsLoading = vi.fn();
  const view = renderHook(() => useFileOperations({
    currentPath,
    selectedItems,
    handleClearSelection,
    handleRefresh,
    setIsLoading,
    isRecycleBin,
    isSingleFile,
    isShareMode,
    items,
  }));
  return { ...view, handleClearSelection, handleRefresh };
}

describe("recycle-bin share operations", () => {
  it("blocks downloads and uses permanent deletion for bin-rooted shares", async () => {
    const { result, handleClearSelection } = renderOperations({ isRecycleBin: true });

    act(() => { result.current.handleDownload(); });
    expect(downloadFiles).not.toHaveBeenCalled();

    act(() => { result.current.handleDelete(); });
    await act(async () => { await result.current.confirmDelete(); });

    expect(deletePermanentFiles).toHaveBeenCalledWith(["/deleted.txt"]);
    expect(deleteFiles).not.toHaveBeenCalled();
    expect(handleClearSelection).toHaveBeenCalledOnce();
  });

  it("sends nested relative operation paths for an actual bin-rooted share", async () => {
    const { result } = renderOperations({
      isRecycleBin: true,
      isShareMode: true,
      currentPath: "/deleted",
      selectedItems: new Set(["child.txt"]),
    });

    act(() => { result.current.handleDelete(); });
    await act(async () => { await result.current.confirmDelete(); });

    expect(deletePermanentFiles).toHaveBeenCalledWith(["/deleted/child.txt"]);
  });
});

describe("literal guest operation paths", () => {
  it("preserves a legitimate recycle_bin folder and literal percent/slash names", async () => {
    const { result } = renderOperations({
      isShareMode: true,
      currentPath: "/recycle_bin",
      selectedItems: new Set(),
    });

    act(() => { result.current.handleRename("report%2Ffinal.txt"); });
    await act(async () => { await result.current.confirmRename("renamed.txt"); });

    expect(renameFile).toHaveBeenCalledWith("/recycle_bin/report%2Ffinal.txt", "renamed.txt");
  });

  it("creates folders relative to an actual bin share but literally elsewhere", async () => {
    const bin = renderOperations({ isShareMode: true, isRecycleBin: true, currentPath: "/" });
    await act(async () => { await bin.result.current.confirmCreateFolder("child"); });
    expect(createFolder).toHaveBeenCalledWith("/", "child");

    const literal = renderOperations({ isShareMode: true, currentPath: "/recycle_bin" });
    await act(async () => { await literal.result.current.confirmCreateFolder("child"); });
    expect(createFolder).toHaveBeenCalledWith("/recycle_bin", "child");
  });
});

describe("single-file downloads and share target types", () => {
  it("downloads a single-file share directly without opening the directory dialog", () => {
    const { result } = renderOperations({ isSingleFile: true, selectedItems: new Set() });

    act(() => { result.current.handleDownload(); });

    expect(downloadFiles).toHaveBeenCalledWith(["/"]);
    expect(result.current.isDownloadDirDialogOpen).toBe(false);
  });

  it("denies direct operations for protected .cloud_delete routes and ordinary listings", async () => {
    const handleClearSelection = vi.fn();
    const handleRefresh = vi.fn(() => Promise.resolve());
    const setIsLoading = vi.fn();
    const { result } = renderHook(() => useFileOperations({
      currentPath: "/.cloud_delete",
      selectedItems: new Set(["Visible.txt"]),
      handleClearSelection,
      handleRefresh,
      setIsLoading,
      isShareMode: true,
      isRecycleBin: false,
    }));

    act(() => {
      result.current.handleDelete();
      result.current.handleRename("Visible.txt");
      result.current.handleCreateFolder();
      result.current.handleDownload("Visible.txt");
      void result.current.handleProperties("Visible.txt");
    });
    await act(async () => {
      await result.current.confirmDelete();
      await result.current.confirmRename("renamed.txt");
      await result.current.confirmCreateFolder("child");
    });

    expect(result.current.isDeleteDialogOpen).toBe(false);
    expect(result.current.isRenameDialogOpen).toBe(false);
    expect(result.current.isCreateFolderDialogOpen).toBe(false);
    expect(result.current.isDownloadDirDialogOpen).toBe(false);
    expect(result.current.isPropertiesDialogOpen).toBe(false);
    expect(deleteFiles).not.toHaveBeenCalled();
    expect(deletePermanentFiles).not.toHaveBeenCalled();
    expect(renameFile).not.toHaveBeenCalled();
    expect(createFolder).not.toHaveBeenCalled();
    expect(downloadFiles).not.toHaveBeenCalled();
  });

  it("denies direct operations when an ordinary listing contains a protected .cloud_delete entry", async () => {
    const handleClearSelection = vi.fn();
    const handleRefresh = vi.fn(() => Promise.resolve());
    const setIsLoading = vi.fn();
    const { result } = renderHook(() => useFileOperations({
      currentPath: "/",
      selectedItems: new Set([".cloud_delete"]),
      handleClearSelection,
      handleRefresh,
      setIsLoading,
      isShareMode: true,
      isRecycleBin: false,
      items: {
        path: "/",
        items: [{
          name: ".cloud_delete",
          type: "dir",
          size: 0,
          modified: "2026-12-29T10:00:00Z",
          url: "",
          path: "/.cloud_delete",
        }],
      },
    }));

    act(() => {
      result.current.handleCut();
      result.current.handleCopy();
      result.current.handleDelete(".cloud_delete");
      result.current.handleRename(".cloud_delete");
      result.current.handleCreateFolder();
    });
    await act(async () => { await result.current.confirmDelete(); });

    expect(result.current.clipboardItems.items).toEqual([]);
    expect(result.current.isDeleteDialogOpen).toBe(false);
    expect(result.current.isRenameDialogOpen).toBe(false);
    expect(result.current.isCreateFolderDialogOpen).toBe(false);
    expect(deleteFiles).not.toHaveBeenCalled();
    expect(renameFile).not.toHaveBeenCalled();
    expect(createFolder).not.toHaveBeenCalled();
  });

  it("resets dialogs and rejects stale confirmations when the share scope changes", async () => {
    const handleClearSelection = vi.fn();
    const handleRefresh = vi.fn(() => Promise.resolve());
    const setIsLoading = vi.fn();
    const { result, rerender } = renderHook(
      ({ scopeKey }: { scopeKey: string }) => useFileOperations({
        currentPath: "/",
        selectedItems: new Set(["Visible.txt"]),
        handleClearSelection,
        handleRefresh,
        setIsLoading,
        isShareMode: true,
        clipboardScopeKey: scopeKey,
      }),
      { initialProps: { scopeKey: "/share/abc/home" } },
    );

    act(() => { result.current.handleDelete(); });
    act(() => { result.current.handleRename("Visible.txt"); });
    act(() => { result.current.handleCreateFolder(); });
    const staleConfirmDelete = result.current.confirmDelete;
    const staleConfirmRename = result.current.confirmRename;
    const staleConfirmCreate = result.current.confirmCreateFolder;
    expect(result.current.isDeleteDialogOpen).toBe(true);
    expect(result.current.isRenameDialogOpen).toBe(true);
    expect(result.current.isCreateFolderDialogOpen).toBe(true);

    rerender({ scopeKey: "/share/other/home" });
    expect(result.current.isDeleteDialogOpen).toBe(false);
    expect(result.current.isRenameDialogOpen).toBe(false);
    expect(result.current.isCreateFolderDialogOpen).toBe(false);

    await act(async () => {
      await staleConfirmDelete();
      await staleConfirmRename("renamed.txt");
      await staleConfirmCreate("child");
    });
    expect(deleteFiles).not.toHaveBeenCalled();
    expect(renameFile).not.toHaveBeenCalled();
    expect(createFolder).not.toHaveBeenCalled();
  });

  it("always treats Share this folder as a directory when a child has the same name", () => {
    const items: ItemsResponse = {
      path: "/Reports",
      items: [{
        name: "Reports",
        type: "file",
        size: 10,
        modified: "2026-12-29T10:00:00Z",
        url: "",
        path: "/Reports/Reports",
      }],
    };
    const { result } = renderOperations({
      currentPath: "/Reports",
      selectedItems: new Set(),
      items,
    });

    act(() => { result.current.handleShare(undefined, true, true); });
    expect(result.current.itemToShare).toBe("/Reports");
    expect(result.current.itemToShareIsFile).toBe(false);

    act(() => { result.current.handleShare("Reports", false, true); });
    expect(result.current.itemToShare).toBe("/Reports/Reports");
    expect(result.current.itemToShareIsFile).toBe(true);
  });
});
