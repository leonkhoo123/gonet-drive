import { act, renderHook } from "@testing-library/react";
import type { MouseEvent, ReactNode } from "react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FileInterface, ItemsResponse } from "@/api/api-file";
import { useFileSelection } from "./useFileSelection";

const documents: FileInterface = {
  name: "Documents",
  type: "dir",
  size: 0,
  modified: "2026-12-29T10:00:00Z",
  url: "",
  path: "/Documents",
  item_count: 2,
};
const hidden: FileInterface = {
  name: ".hidden",
  type: "file",
  size: 12,
  modified: "2026-12-29T10:00:00Z",
  url: "",
  path: "/.hidden",
};
const items: ItemsResponse = { path: "/", items: [documents, hidden] };

const clickEvent = {
  stopPropagation: vi.fn(),
  preventDefault: vi.fn(),
  shiftKey: false,
  ctrlKey: false,
  metaKey: false,
} as unknown as MouseEvent;

function Wrapper({ children }: { children: ReactNode }) {
  return <MemoryRouter initialEntries={["/home"]}>{children}</MemoryRouter>;
}

function renderSelection(initialItems: ItemsResponse = items) {
  const noop: () => void = vi.fn();
  return renderHook(
    ({ currentItems }: { currentItems: ItemsResponse }) => useFileSelection(
      currentItems,
      "/",
      noop,
      noop,
      noop,
      noop,
      noop,
    ),
    { initialProps: { currentItems: initialItems }, wrapper: Wrapper },
  );
}

beforeEach(() => {
  vi.stubGlobal("matchMedia", vi.fn((query: string) => ({
    matches: query.includes("max-width"),
    media: query,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  })));
});

describe("mobile file selection transitions", () => {
  it("enters and cancels zero-item Select mode", () => {
    const { result } = renderSelection();

    expect(result.current.isSelectionMode).toBe(false);
    act(() => { result.current.handleEnterSelectionMode(); });
    expect(result.current.isSelectionMode).toBe(true);
    expect(result.current.selectedItems.size).toBe(0);

    act(() => { result.current.handleFileClick(documents, 0, clickEvent, "touch"); });
    expect(result.current.selectedItems.has("Documents")).toBe(true);
    act(() => { result.current.handleFileClick(documents, 0, clickEvent, "touch"); });
    expect(result.current.selectedItems.size).toBe(0);
    expect(result.current.isSelectionMode).toBe(false);

    act(() => { result.current.handleClearSelection(); });
    expect(result.current.isSelectionMode).toBe(false);
  });

  it("keeps the existing long-press selection exit behavior", () => {
    const { result } = renderSelection();

    act(() => { result.current.handleFileContextMenu(documents, 0); });
    expect(result.current.isSelectionMode).toBe(true);
    expect(result.current.selectedItems).toEqual(new Set(["Documents"]));

    act(() => { result.current.handleFileClick(documents, 0, clickEvent, "touch"); });
    expect(result.current.selectedItems.size).toBe(0);
    expect(result.current.isSelectionMode).toBe(false);
  });

  it("selects only visible matches and remains in selection mode when the circle deselects all", () => {
    const { result } = renderSelection({ path: "/", items: [documents] });

    act(() => { result.current.handleToggleSelectAll(); });
    expect(result.current.selectedItems).toEqual(new Set(["Documents"]));
    expect(result.current.selectedItems.has(".hidden")).toBe(false);

    act(() => { result.current.handleToggleSelectAll(); });
    expect(result.current.selectedItems.size).toBe(0);
    expect(result.current.isSelectionMode).toBe(true);
  });

  it("keeps selection mode after long-press entry and select-all deselection, then cancels cleanly", () => {
    const { result } = renderSelection({ path: "/", items: [documents] });

    act(() => { result.current.handleFileContextMenu(documents, 0); });
    expect(result.current.isSelectionMode).toBe(true);
    act(() => { result.current.handleToggleSelectAll(); });
    expect(result.current.selectedItems.size).toBe(0);
    expect(result.current.isSelectionMode).toBe(true);

    act(() => { result.current.handleToggleSelectAll(); });
    expect(result.current.selectedItems).toEqual(new Set(["Documents"]));
    expect(result.current.isSelectionMode).toBe(true);

    act(() => { result.current.handleClearSelection(); });
    expect(result.current.isSelectionMode).toBe(false);
  });

  it("still exits on an ordinary last-item tap after explicit select-all", () => {
    const { result } = renderSelection({ path: "/", items: [documents] });

    act(() => { result.current.handleEnterSelectionMode(); });
    act(() => { result.current.handleToggleSelectAll(); });
    expect(result.current.selectedItems).toEqual(new Set(["Documents"]));
    act(() => { result.current.handleFileClick(documents, 0, clickEvent, "touch"); });

    expect(result.current.selectedItems.size).toBe(0);
    expect(result.current.isSelectionMode).toBe(false);
  });

  it("returns to normal browsing when a selection-circle item is deselected", () => {
    const { result } = renderSelection();

    act(() => { result.current.handleSelectItem(documents, 0); });
    expect(result.current.isSelectionMode).toBe(true);
    expect(result.current.selectedItems.has("Documents")).toBe(true);

    act(() => { result.current.handleSelectItem(documents, 0); });
    expect(result.current.selectedItems.size).toBe(0);
    expect(result.current.isSelectionMode).toBe(false);
  });

  it("makes mobile deselect-all reach zero even if a stale invisible name was selected", () => {
    const { result } = renderSelection({ path: "/", items: [documents] });
    act(() => { result.current.setSelectedItems(new Set(["Documents", ".hidden"])); });
    act(() => { result.current.handleToggleSelectAll(); });

    expect(result.current.selectedItems.size).toBe(0);
    expect(result.current.isSelectionMode).toBe(true);
  });

  it("uses desktop selection semantics for mouse clicks even at mobile width", () => {
    const { result } = renderSelection();
    const shiftClick = { ...clickEvent, shiftKey: true } as unknown as MouseEvent;

    act(() => { result.current.handleFileClick(documents, 0, clickEvent, "mouse"); });
    expect(result.current.selectedItems).toEqual(new Set(["Documents"]));

    act(() => { result.current.handleFileClick(hidden, 1, clickEvent, "mouse"); });
    expect(result.current.selectedItems).toEqual(new Set([".hidden"]));

    act(() => { result.current.handleFileClick(documents, 0, clickEvent, "mouse"); });
    act(() => { result.current.handleFileClick(hidden, 1, shiftClick, "mouse"); });
    expect(result.current.selectedItems).toEqual(new Set(["Documents", ".hidden"]));
  });

  it("preserves desktop's existing additive select-all behavior", () => {
    vi.stubGlobal("matchMedia", vi.fn((query: string) => ({
      matches: false,
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })));
    const { result } = renderSelection({ path: "/", items: [documents] });
    act(() => { result.current.setSelectedItems(new Set(["Documents", ".hidden"])); });
    act(() => { result.current.handleToggleSelectAll(); });

    expect(result.current.selectedItems).toEqual(new Set([".hidden"]));
  });
});
