import { act, renderHook } from "@testing-library/react";
import type { MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent } from "react";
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

const folder: FileInterface = {
  name: "Reports",
  type: "dir",
  size: 0,
  modified: "2026-12-29T10:00:00Z",
  url: "",
  path: "/Reports",
  item_count: 0,
};

function makeClickEvent(overrides: Partial<ReactMouseEvent> = {}) {
  const preventDefault = vi.fn();
  const stopPropagation = vi.fn();
  return {
    event: {
      preventDefault,
      stopPropagation,
      shiftKey: false,
      ctrlKey: false,
      metaKey: false,
      button: 0,
      ...overrides,
    } as unknown as ReactMouseEvent,
    preventDefault,
    stopPropagation,
  };
}

function dispatchPointerDown(pointerType: string, button = 0) {
  const event = new Event("pointerdown", { bubbles: true });
  Object.defineProperty(event, "pointerType", { value: pointerType });
  Object.defineProperty(event, "button", { value: button });
  window.dispatchEvent(event);
}

function dispatchKeyDown(key = "Enter") {
  window.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
}

function makePointerDownEvent(pointerType: string) {
  const stopPropagation = vi.fn();
  return {
    event: {
      pointerType,
      button: 0,
      stopPropagation,
    } as unknown as ReactPointerEvent,
    stopPropagation,
  };
}

function dispatchPointerEvent(type: "pointermove" | "pointercancel", pointerType: string) {
  const event = new Event(type, { bubbles: true });
  Object.defineProperty(event, "pointerType", { value: pointerType });
  window.dispatchEvent(event);
}

beforeEach(() => {
  vi.useFakeTimers();
  document.body.innerHTML = '<div id="file-item-0"></div>';
});

afterEach(() => {
  vi.useRealTimers();
  document.body.innerHTML = "";
});

function renderInteraction({
  isSelectionMode = false,
  selectedItems = new Set<string>(),
}: {
  isSelectionMode?: boolean;
  selectedItems?: Set<string>;
} = {}) {
  const onFileClick = vi.fn();
  const onFileDoubleClick = vi.fn();
  const onFileContextMenu = vi.fn();
  const onLongPressPreview = vi.fn();
  const view = renderHook(() => useFileInteraction({
    onFileClick,
    onFileDoubleClick,
    onFileContextMenu,
    selectedItems,
    isSelectionMode,
    onLongPressPreview,
  }));
  return { ...view, onFileClick, onFileDoubleClick, onFileContextMenu, onLongPressPreview };
}

describe("useFileInteraction modality behavior", () => {
  it("uses desktop selection click semantics for mouse clicks", () => {
    const { result, onFileClick } = renderInteraction();
    const { event } = makeClickEvent();

    act(() => { result.current.handleItemClick(folder, 0, event); });

    expect(onFileClick).toHaveBeenCalledWith(folder, 0, event, "mouse");
    expect(result.current.transitioningFolder).toBeNull();
  });

  it("opens on a touch tap after the transition animation", () => {
    const { result, onFileClick } = renderInteraction();
    dispatchPointerDown("touch");
    const { event } = makeClickEvent();

    act(() => { result.current.handleItemClick(folder, 0, event); });

    expect(result.current.transitioningFolder).toBe(folder.name);
    expect(onFileClick).not.toHaveBeenCalled();
    act(() => { vi.advanceTimersByTime(75); });
    expect(onFileClick).toHaveBeenCalledTimes(1);
    expect(onFileClick.mock.calls[0][3]).toBe("touch");
  });

  it("tracks pen input and opens on tap", () => {
    const { result, onFileClick } = renderInteraction();
    dispatchPointerDown("pen");

    act(() => { result.current.handleItemClick(folder, 0, makeClickEvent().event); });
    act(() => { vi.advanceTimersByTime(75); });

    expect(onFileClick).toHaveBeenCalledTimes(1);
    expect(onFileClick.mock.calls[0][3]).toBe("pen");
  });

  it("treats keyboard activation as an immediate activate/open action", () => {
    const { result, onFileClick } = renderInteraction();
    dispatchKeyDown();

    act(() => { result.current.handleItemClick(folder, 0, makeClickEvent().event); });

    expect(onFileClick).toHaveBeenCalledTimes(1);
    expect(onFileClick.mock.calls[0][3]).toBe("keyboard");
    expect(result.current.transitioningFolder).toBeNull();
  });

  it("toggles immediately on a touch tap while in selection mode", () => {
    const { result, onFileClick } = renderInteraction({
      isSelectionMode: true,
      selectedItems: new Set(["photo.jpg"]),
    });
    dispatchPointerDown("touch");

    act(() => { result.current.handleItemClick(photo, 0, makeClickEvent().event); });

    expect(onFileClick).toHaveBeenCalledTimes(1);
    expect(onFileClick.mock.calls[0][3]).toBe("touch");
    expect(result.current.transitioningFolder).toBeNull();
  });

  it("only opens on double-click for mouse input", () => {
    const { result, onFileDoubleClick } = renderInteraction();
    dispatchPointerDown("mouse");

    act(() => { result.current.handleItemDoubleClick(folder); });
    act(() => { vi.advanceTimersByTime(75); });
    expect(onFileDoubleClick).toHaveBeenCalledTimes(1);

    dispatchPointerDown("touch");
    act(() => { result.current.handleItemDoubleClick(folder); });
    act(() => { vi.advanceTimersByTime(75); });

    dispatchPointerDown("pen");
    act(() => { result.current.handleItemDoubleClick(folder); });
    act(() => { vi.advanceTimersByTime(75); });

    expect(onFileDoubleClick).toHaveBeenCalledTimes(1);
  });
});

describe("long-press behavior", () => {
  it("selects the pressed item outside selection mode without synthetic context menu or DOM marker", () => {
    const { result, onFileClick, onFileContextMenu, onLongPressPreview } = renderInteraction();
    const documentContextMenu = vi.fn();
    document.addEventListener("contextmenu", documentContextMenu);

    act(() => { result.current.handleTouchStart(photo, 0); });
    act(() => { vi.advanceTimersByTime(500); });

    expect(onFileContextMenu).toHaveBeenCalledWith(photo, 0);
    expect(onLongPressPreview).not.toHaveBeenCalled();
    expect(document.getElementById("file-item-0")).not.toHaveAttribute("data-long-pressed");
    expect(documentContextMenu).not.toHaveBeenCalled();

    // The synthetic click after a long hold is suppressed within the window.
    act(() => { vi.advanceTimersByTime(100); });
    const clickEvent = makeClickEvent();
    act(() => { result.current.handleItemClick(photo, 0, clickEvent.event); });
    expect(clickEvent.preventDefault).toHaveBeenCalled();
    expect(clickEvent.stopPropagation).toHaveBeenCalled();
    expect(onFileClick).not.toHaveBeenCalled();

    document.removeEventListener("contextmenu", documentContextMenu);
  });

  it("does not swallow keyboard activation after an unmatched long-press suppression", () => {
    const { result, onFileClick } = renderInteraction();

    act(() => { result.current.handleTouchStart(photo, 0); });
    act(() => { vi.advanceTimersByTime(500); });
    act(() => { vi.advanceTimersByTime(2000); });
    dispatchKeyDown("Enter");
    const clickEvent = makeClickEvent();
    act(() => { result.current.handleItemClick(photo, 0, clickEvent.event); });

    expect(onFileClick).toHaveBeenCalledTimes(1);
    expect(onFileClick.mock.calls[0][3]).toBe("keyboard");
    expect(clickEvent.preventDefault).not.toHaveBeenCalled();
  });

  it("does not swallow pen activation after an unmatched long-press suppression", () => {
    const { result, onFileClick } = renderInteraction();

    act(() => { result.current.handleTouchStart(photo, 0); });
    act(() => { vi.advanceTimersByTime(500); });
    act(() => { vi.advanceTimersByTime(2000); });
    dispatchPointerDown("pen");
    const clickEvent = makeClickEvent();
    act(() => { result.current.handleItemClick(photo, 0, clickEvent.event); });
    act(() => { vi.advanceTimersByTime(75); });

    expect(onFileClick).toHaveBeenCalledTimes(1);
    expect(onFileClick.mock.calls[0][3]).toBe("pen");
  });

  it("clears suppression when a new pointer gesture starts within the window", () => {
    const { result, onFileClick } = renderInteraction();

    act(() => { result.current.handleTouchStart(photo, 0); });
    act(() => { vi.advanceTimersByTime(500); });
    dispatchPointerDown("pen");
    const clickEvent = makeClickEvent();
    act(() => { result.current.handleItemClick(photo, 0, clickEvent.event); });
    act(() => { vi.advanceTimersByTime(75); });

    expect(onFileClick).toHaveBeenCalledTimes(1);
    expect(onFileClick.mock.calls[0][3]).toBe("pen");
  });

  it("selects on a pen long press and suppresses the following synthetic click", () => {
    const { result, onFileClick, onFileContextMenu, onLongPressPreview } = renderInteraction();
    const { event, stopPropagation } = makePointerDownEvent("pen");

    act(() => { result.current.handlePointerDown(event, photo, 0); });
    expect(stopPropagation).toHaveBeenCalled();
    act(() => { vi.advanceTimersByTime(500); });

    expect(onFileContextMenu).toHaveBeenCalledWith(photo, 0);
    expect(onLongPressPreview).not.toHaveBeenCalled();

    const clickEvent = makeClickEvent();
    act(() => { result.current.handleItemClick(photo, 0, clickEvent.event); });
    expect(clickEvent.preventDefault).toHaveBeenCalled();
    expect(clickEvent.stopPropagation).toHaveBeenCalled();
    expect(onFileClick).not.toHaveBeenCalled();
  });

  it("previews on a pen long press in selection mode", () => {
    const { result, onFileContextMenu, onLongPressPreview } = renderInteraction({ isSelectionMode: true });
    const { event } = makePointerDownEvent("pen");

    act(() => { result.current.handlePointerDown(event, photo, 0); });
    act(() => { vi.advanceTimersByTime(500); });

    expect(onLongPressPreview).toHaveBeenCalledWith(photo, 0);
    expect(onFileContextMenu).not.toHaveBeenCalled();
  });

  it("clears a pending long-press timer on unmount", () => {
    const { result, unmount, onFileContextMenu, onLongPressPreview } = renderInteraction();

    act(() => { result.current.handleTouchStart(photo, 0); });
    unmount();
    act(() => { vi.advanceTimersByTime(500); });

    expect(onFileContextMenu).not.toHaveBeenCalled();
    expect(onLongPressPreview).not.toHaveBeenCalled();
  });

  it("keeps media preview in zero-item Select mode without changing selection", () => {
    const { result, onFileContextMenu, onLongPressPreview } = renderInteraction({ isSelectionMode: true });

    act(() => { result.current.handleTouchStart(photo, 0); });
    act(() => { vi.advanceTimersByTime(500); });

    expect(onLongPressPreview).toHaveBeenCalledWith(photo, 0);
    expect(onFileContextMenu).not.toHaveBeenCalled();
    expect(document.getElementById("file-item-0")).not.toHaveAttribute("data-long-pressed");
  });

  it("cancels long press when the touch moves", () => {
    const { result, onFileContextMenu, onLongPressPreview } = renderInteraction();

    act(() => { result.current.handleTouchStart(photo, 0); });
    act(() => { result.current.handleTouchMove(); });
    act(() => { vi.advanceTimersByTime(500); });

    expect(onFileContextMenu).not.toHaveBeenCalled();
    expect(onLongPressPreview).not.toHaveBeenCalled();
  });

  it("ignores browser touch pointermove/pointercancel while the finger is held", () => {
    const { result, onFileContextMenu } = renderInteraction();
    const { event } = makePointerDownEvent("touch");

    act(() => { result.current.handlePointerDown(event, photo, 0); });
    act(() => { dispatchPointerEvent("pointermove", "touch"); });
    act(() => { dispatchPointerEvent("pointercancel", "touch"); });
    act(() => { vi.advanceTimersByTime(500); });

    expect(onFileContextMenu).toHaveBeenCalledWith(photo, 0);
  });

  it("cancels a pen long press when the pen moves or is canceled", () => {
    const moved = renderInteraction();
    const movedDown = makePointerDownEvent("pen");
    act(() => { moved.result.current.handlePointerDown(movedDown.event, photo, 0); });
    act(() => { dispatchPointerEvent("pointermove", "pen"); });
    act(() => { vi.advanceTimersByTime(500); });
    expect(moved.onFileContextMenu).not.toHaveBeenCalled();

    const canceled = renderInteraction();
    const canceledDown = makePointerDownEvent("pen");
    act(() => { canceled.result.current.handlePointerDown(canceledDown.event, photo, 0); });
    act(() => { dispatchPointerEvent("pointercancel", "pen"); });
    act(() => { vi.advanceTimersByTime(500); });
    expect(canceled.onFileContextMenu).not.toHaveBeenCalled();
  });
});

describe("context-menu guard", () => {
  it("allows mouse context menus", () => {
    const { result } = renderInteraction();
    dispatchPointerDown("mouse", 2);
    const clickEvent = makeClickEvent({ button: 2 });

    act(() => { result.current.handleContextMenu(clickEvent.event); });

    expect(clickEvent.preventDefault).not.toHaveBeenCalled();
    expect(clickEvent.stopPropagation).not.toHaveBeenCalled();
  });

  it.each(["touch", "pen"] as const)("blocks %s context menus", (modality) => {
    const { result } = renderInteraction();
    dispatchPointerDown(modality, 2);
    const clickEvent = makeClickEvent({ button: 2 });

    act(() => { result.current.handleContextMenu(clickEvent.event); });

    expect(clickEvent.preventDefault).toHaveBeenCalled();
    expect(clickEvent.stopPropagation).toHaveBeenCalled();
  });

  it("allows keyboard context menus", () => {
    const { result } = renderInteraction();
    dispatchKeyDown("ContextMenu");
    const clickEvent = makeClickEvent({ button: 0 });

    act(() => { result.current.handleContextMenu(clickEvent.event); });

    expect(clickEvent.preventDefault).not.toHaveBeenCalled();
    expect(clickEvent.stopPropagation).not.toHaveBeenCalled();
  });

  it.each(["touch", "pen"] as const)("stops %s pointerdown propagation for Radix", (modality) => {
    const { result } = renderInteraction();
    const { event, stopPropagation } = makePointerDownEvent(modality);

    act(() => {
      result.current.handlePointerDown(event, folder, 0);
      result.current.handleTouchEnd();
    });

    expect(stopPropagation).toHaveBeenCalled();
  });

  it("does not stop mouse pointerdown propagation", () => {
    const { result } = renderInteraction();
    const { event, stopPropagation } = makePointerDownEvent("mouse");

    act(() => { result.current.handlePointerDown(event, folder, 0); });

    expect(stopPropagation).not.toHaveBeenCalled();
  });
});
