import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FileInterface } from "@/api/api-file";
import { useFileInteraction } from "./useFileInteraction";

const photo: FileInterface = {
  name: "photo.jpg",
  type: "file",
  size: 123,
  modified: "2026-12-29T10:00:00Z",
  url: "/photo/play/file/photo.jpg",
  path: "/photo.jpg",
  media_type: "photo",
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("matchMedia", vi.fn((query: string) => ({
    matches: query.includes("coarse"),
    media: query,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  })));
  document.body.innerHTML = '<div id="file-item-0"></div>';
});

afterEach(() => {
  vi.useRealTimers();
  document.body.innerHTML = "";
});

function renderInteraction(isSelectionMode: boolean) {
  const onFileClick = vi.fn();
  const onFileDoubleClick = vi.fn();
  const onFileContextMenu = vi.fn();
  const onLongPressPreview = vi.fn();
  const view = renderHook(() => useFileInteraction({
    onFileClick,
    onFileDoubleClick,
    onFileContextMenu,
    selectedItems: new Set<string>(),
    isSelectionMode,
    isTouchDevice: true,
    onLongPressPreview,
  }));
  return { ...view, onFileContextMenu, onLongPressPreview };
}

describe("mobile long-press behavior", () => {
  it("still selects the pressed item outside selection mode", () => {
    const { result, onFileContextMenu, onLongPressPreview } = renderInteraction(false);

    act(() => { result.current.handleTouchStart(photo, 0); });
    act(() => { vi.advanceTimersByTime(500); });

    expect(onFileContextMenu).toHaveBeenCalledWith(photo, 0);
    expect(onLongPressPreview).not.toHaveBeenCalled();
    expect(document.getElementById("file-item-0")).toHaveAttribute("data-long-pressed", "true");
  });

  it("keeps media preview in zero-item Select mode without changing selection", () => {
    const { result, onFileContextMenu, onLongPressPreview } = renderInteraction(true);

    act(() => { result.current.handleTouchStart(photo, 0); });
    act(() => { vi.advanceTimersByTime(500); });

    expect(onLongPressPreview).toHaveBeenCalledWith(photo, 0);
    expect(onFileContextMenu).not.toHaveBeenCalled();
    expect(document.getElementById("file-item-0")).toHaveAttribute("data-long-pressed", "true");
  });

  it("cancels long press when the touch moves", () => {
    const { result, onFileContextMenu, onLongPressPreview } = renderInteraction(false);

    act(() => { result.current.handleTouchStart(photo, 0); });
    act(() => { result.current.handleTouchMove(); });
    act(() => { vi.advanceTimersByTime(500); });

    expect(onFileContextMenu).not.toHaveBeenCalled();
    expect(onLongPressPreview).not.toHaveBeenCalled();
  });
});
