import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ItemsResponse } from "@/api/api-file";
import { useShareUploadController } from "./useShareUploadController";

const listing: ItemsResponse = {
  path: "/",
  items: [],
  is_single_file: false,
  share_root: "/Shared",
};

function baseProps(handleUploadFiles = vi.fn()) {
  return {
    shareId: "abc",
    authority: "modify",
    currentPath: "/",
    shareRoot: "/Shared",
    items: listing,
    error: false,
    isLoading: false,
    isSingleFile: false,
    isRecycleBin: false,
    isRecycleBinSelected: false,
    mutationAuthority: "modify" as const,
    hasModifySession: true,
    handleUploadFiles,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  sessionStorage.clear();
  sessionStorage.setItem("share_authority", "modify");
});

describe("useShareUploadController", () => {
  it("rejects deferred upload execution after the share ID changes", () => {
    const handleUploadFiles = vi.fn();
    const initialProps = baseProps(handleUploadFiles);
    const { result, rerender } = renderHook(
      ({ shareId, shareRoot }: { shareId: string; shareRoot: string }) => useShareUploadController({
        ...initialProps,
        shareId,
        shareRoot,
      }),
      { initialProps: { shareId: "abc", shareRoot: "/Shared" } },
    );
    const files = [new File(["content"], "report.txt")];

    act(() => { result.current.requestShareUpload(files); });
    expect(handleUploadFiles).toHaveBeenCalledWith(files, "/");

    rerender({ shareId: "other", shareRoot: "/Other" });
    expect(result.current.canUpload(files, "/")).toBe(false);

    act(() => { result.current.requestShareUpload(files); });
    expect(handleUploadFiles).toHaveBeenCalledTimes(2);
    expect(result.current.canUpload(files, "/")).toBe(true);
  });
});
