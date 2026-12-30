import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { StrictMode, useState, type MouseEvent, type ReactNode } from "react";
import { BrowserRouter, MemoryRouter, useLocation, useNavigate } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FileInterface, ItemsResponse } from "@/api/api-file";
import { useDialogHistory } from "@/hooks/useDialogHistory";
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

function BrowserSelectionHarness() {
  const noop: () => void = vi.fn();
  const selection = useFileSelection(
    items,
    "/Documents",
    noop,
    noop,
    noop,
    noop,
    noop,
    "/home",
  );
  const location = useLocation();
  const navigate = useNavigate();
  return (
    <>
      <output data-testid="mode">{selection.isSelectionMode ? "on" : "off"}</output>
      <output data-testid="path">{location.pathname}</output>
      <button type="button" onClick={selection.handleEnterSelectionMode}>Enter select</button>
      <button type="button" onClick={selection.handleClearSelection}>Clear select</button>
      <button type="button" onClick={() => { void navigate("/home/Documents/Sub"); }}>Open subfolder</button>
    </>
  );
}

function DialogSelectionHarness() {
  const noop: () => void = vi.fn();
  const selection = useFileSelection(items, "/Documents", noop, noop, noop, noop, noop, "/home");
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  useDialogHistory(isDialogOpen, () => { setIsDialogOpen(false); });
  return (
    <>
      <output data-testid="mode">{selection.isSelectionMode ? "on" : "off"}</output>
      <output data-testid="dialog">{isDialogOpen ? "open" : "closed"}</output>
      <button type="button" onClick={selection.handleEnterSelectionMode}>Enter select</button>
      <button type="button" onClick={selection.handleClearSelection}>Clear select</button>
      <button type="button" onClick={() => { setIsDialogOpen(true); }}>Open dialog</button>
      <button type="button" onClick={() => { setIsDialogOpen(false); }}>Close dialog</button>
    </>
  );
}

function PathProbe() {
  const location = useLocation();
  return <output data-testid="path">{location.pathname}</output>;
}

function setHistoryStack(...paths: string[]) {
  window.history.replaceState(null, "", paths[0]);
  for (const path of paths.slice(1)) {
    window.history.pushState(null, "", path);
  }
}

function renderBrowserSelection(strictMode = false) {
  const tree = (
    <BrowserRouter>
      <BrowserSelectionHarness />
    </BrowserRouter>
  );
  return render(strictMode ? <StrictMode>{tree}</StrictMode> : tree);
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

describe("selection mode Android back behavior", () => {
  it("exits selection mode on back without leaving the current directory", async () => {
    setHistoryStack("/home", "/home/Documents");
    renderBrowserSelection();
    expect(screen.getByTestId("path")).toHaveTextContent("/home/Documents");

    fireEvent.click(screen.getByRole("button", { name: "Enter select" }));
    expect(screen.getByTestId("mode")).toHaveTextContent("on");

    act(() => { window.history.back(); });

    await waitFor(() => { expect(screen.getByTestId("mode")).toHaveTextContent("off"); });
    expect(screen.getByTestId("path")).toHaveTextContent("/home/Documents");
  });

  it("pops its history entry when selection is cleared from the UI", async () => {
    setHistoryStack("/home", "/home/Documents");
    renderBrowserSelection();

    fireEvent.click(screen.getByRole("button", { name: "Enter select" }));
    fireEvent.click(screen.getByRole("button", { name: "Clear select" }));

    await waitFor(() => {
      const state = window.history.state as Record<string, unknown> | null;
      expect(Object.keys(state ?? {}).some(key => key.startsWith("__gonetBackGuard_"))).toBe(false);
    });

    act(() => { window.history.back(); });
    await waitFor(() => { expect(screen.getByTestId("path")).toHaveTextContent("/home"); });
  });

  it("keeps normal back navigation when selection mode was never activated", async () => {
    setHistoryStack("/home", "/home/Documents");
    renderBrowserSelection();

    act(() => { window.history.back(); });

    await waitFor(() => { expect(screen.getByTestId("path")).toHaveTextContent("/home"); });
  });

  it("pushes only one guard entry under React StrictMode and still exits on back", async () => {
    setHistoryStack("/home", "/home/Documents");
    renderBrowserSelection(true);

    const historyLengthBefore = window.history.length;
    fireEvent.click(screen.getByRole("button", { name: "Enter select" }));
    expect(screen.getByTestId("mode")).toHaveTextContent("on");
    expect(window.history.length).toBe(historyLengthBefore + 1);

    act(() => { window.history.back(); });

    await waitFor(() => { expect(screen.getByTestId("mode")).toHaveTextContent("off"); });
    expect(screen.getByTestId("path")).toHaveTextContent("/home/Documents");
  });

  it("skips a stale selection entry after navigating away while selecting", async () => {
    setHistoryStack("/home", "/home/Documents");
    renderBrowserSelection();

    fireEvent.click(screen.getByRole("button", { name: "Enter select" }));
    fireEvent.click(screen.getByRole("button", { name: "Open subfolder" }));
    await waitFor(() => { expect(screen.getByTestId("path")).toHaveTextContent("/home/Documents/Sub"); });
    expect(screen.getByTestId("mode")).toHaveTextContent("off");

    act(() => { window.history.back(); });

    await waitFor(() => { expect(screen.getByTestId("path")).toHaveTextContent("/home/Documents"); });

    act(() => { window.history.forward(); });

    await waitFor(() => { expect(screen.getByTestId("path")).toHaveTextContent("/home/Documents/Sub"); });
  });

  it("closes only the dialog first when a dialog is open above selection mode", async () => {
    setHistoryStack("/home", "/home/Documents");
    render(
      <BrowserRouter>
        <PathProbe />
        <DialogSelectionHarness />
      </BrowserRouter>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Enter select" }));
    fireEvent.click(screen.getByRole("button", { name: "Open dialog" }));
    expect(screen.getByTestId("dialog")).toHaveTextContent("open");

    act(() => { window.history.back(); });

    await waitFor(() => { expect(screen.getByTestId("dialog")).toHaveTextContent("closed"); });
    expect(screen.getByTestId("mode")).toHaveTextContent("on");
    expect(screen.getByTestId("path")).toHaveTextContent("/home/Documents");

    act(() => { window.history.back(); });

    await waitFor(() => { expect(screen.getByTestId("mode")).toHaveTextContent("off"); });
    expect(screen.getByTestId("path")).toHaveTextContent("/home/Documents");
  });

  it("removes a dialog history entry when closed from the UI before exiting selection", async () => {
    setHistoryStack("/home", "/home/Documents");
    render(
      <BrowserRouter>
        <PathProbe />
        <DialogSelectionHarness />
      </BrowserRouter>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Enter select" }));
    fireEvent.click(screen.getByRole("button", { name: "Open dialog" }));
    fireEvent.click(screen.getByRole("button", { name: "Close dialog" }));
    await waitFor(() => { expect(screen.getByTestId("dialog")).toHaveTextContent("closed"); });
    await waitFor(() => {
      const state = window.history.state as Record<string, unknown> | null;
      const guardKeys = Object.keys(state ?? {}).filter(key => key.startsWith("__gonetBackGuard_"));
      expect(guardKeys).toHaveLength(1);
    });

    act(() => { window.history.back(); });

    await waitFor(() => { expect(screen.getByTestId("mode")).toHaveTextContent("off"); });
    expect(screen.getByTestId("path")).toHaveTextContent("/home/Documents");
  });
});
