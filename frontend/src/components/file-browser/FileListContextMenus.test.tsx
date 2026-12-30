import { act, fireEvent, render, screen } from "@testing-library/react";
import type { ComponentProps, ReactElement } from "react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ItemsResponse } from "@/api/api-file";
import { PreferencesProvider } from "@/context/PreferencesContext";
import HomeFileList from "@/components/home/HomeFileList";
import ShareFileList from "@/components/share/ShareFileList";
import { installViewport, makeFile, makeListing } from "@/test/pageTestUtils";

const emptyListing: ItemsResponse = {
  path: "/",
  items: [],
  folder_count: 0,
  file_count: 0,
  count: 0,
  is_single_file: false,
};

type OwnerOverrides = Partial<ComponentProps<typeof HomeFileList>>;
type GuestOverrides = Partial<ComponentProps<typeof ShareFileList>>;

function renderList(list: ReactElement) {
  return render(
    <MemoryRouter>
      <PreferencesProvider>{list}</PreferencesProvider>
    </MemoryRouter>,
  );
}

function ownerList(items: ItemsResponse = emptyListing, overrides: OwnerOverrides = {}) {
  const noop = vi.fn();
  return (
    <HomeFileList
      isLoading={false}
      error={false}
      items={items}
      selectedItems={new Set()}
      isSelectionMode={false}
      onSelectItem={noop}
      scrollElement={null}
      setScrollElement={noop}
      mobileChromeHeight={0}
      onRefresh={noop}
      onFileClick={noop}
      onFileContextMenu={noop}
      onFileDoubleClick={noop}
      onCut={noop}
      onCopy={noop}
      onRename={noop}
      onDelete={noop}
      onPaste={noop}
      onProperties={noop}
      onDownload={noop}
      onCreateFolder={noop}
      clipboardItems={[]}
      clipboardItemsCount={0}
      clipboardOperation={null}
      currentPath="/"
      onUploadDrop={noop}
      onBack={noop}
      searchQuery=""
      searchCaseSensitive={false}
      isSearchOpen={false}
      onSearchClose={noop}
      onSearchQueryChange={noop}
      onToggleSearchCaseSensitive={noop}
      {...overrides}
    />
  );
}

function guestList(items: ItemsResponse = emptyListing, overrides: GuestOverrides = {}) {
  const noop = vi.fn();
  return (
    <ShareFileList
      isLoading={false}
      error={false}
      items={items}
      selectedItems={new Set()}
      isSelectionMode={false}
      onSelectItem={noop}
      scrollElement={null}
      setScrollElement={noop}
      mobileChromeHeight={0}
      onRefresh={noop}
      onFileClick={noop}
      onFileContextMenu={noop}
      onFileDoubleClick={noop}
      onCut={noop}
      onCopy={noop}
      onRename={noop}
      onDelete={noop}
      onPaste={noop}
      onProperties={noop}
      onDownload={noop}
      onCreateFolder={noop}
      clipboardItems={[]}
      clipboardItemsCount={0}
      clipboardOperation={null}
      currentPath="/"
      shareRoot="/Shared"
      onUploadDrop={noop}
      onBack={noop}
      authority="modify"
      mobileAuthority="view"
      searchQuery=""
      searchCaseSensitive={false}
      isSearchOpen={false}
      onSearchClose={noop}
      onSearchQueryChange={noop}
      onToggleSearchCaseSensitive={noop}
      {...overrides}
    />
  );
}

function touchContextMenu(target: Element) {
  fireEvent.pointerDown(target, { pointerType: "touch", button: 0 });
  fireEvent.touchStart(target);
  fireEvent.contextMenu(target, { button: 0, clientX: 10, clientY: 10 });
}

function openRowContextMenu() {
  const row = document.getElementById("file-item-0");
  if (!row) throw new Error("Expected file row");
  fireEvent.pointerDown(row, { pointerType: "mouse", button: 2 });
  fireEvent.contextMenu(row, { button: 2, clientX: 10, clientY: 10 });
}

function menuStructure(): string[] {
  const menu = screen.getByRole("menu");
  return Array.from(
    menu.querySelectorAll<HTMLElement>(
      '[data-slot="context-menu-item"], [data-slot="context-menu-separator"]',
    ),
  ).map((element) => {
    if (element.dataset.slot === "context-menu-separator") return "---";
    return element.textContent.trim();
  });
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  localStorage.setItem("preferences_viewMode", "grid");
});

afterEach(() => {
  vi.useRealTimers();
});

describe("guest view-only row context menu", () => {
  it("keeps a single separator between Open, Download, and Info", async () => {
    installViewport({ width: 1280, coarse: false });
    renderList(
      guestList(makeListing([makeFile("Folder", "dir")]), {
        authority: "view",
        mobileAuthority: "view",
      }),
    );

    openRowContextMenu();
    await screen.findByRole("menuitem", { name: "Info" });

    expect(menuStructure()).toEqual(["Open", "---", "Download All", "---", "Info"]);
  });
});

describe.each([
  ["owner", ownerList],
  ["guest", guestList],
] as const)("%s directory context menus", (label, makeList) => {
  it("shows the directory menu for mouse right-click at mobile width", async () => {
    installViewport({ width: 375, coarse: false });
    renderList(makeList());

    fireEvent.contextMenu(screen.getByText("This folder is empty."), { button: 2, clientX: 10, clientY: 10 });

    expect(await screen.findByRole("menuitem", { name: "Info" })).toBeVisible();
    if (label === "owner") {
      expect(screen.getByRole("menuitem", { name: "New Folder" })).toBeVisible();
    } else {
      expect(screen.queryByRole("menuitem", { name: "New Folder" })).not.toBeInTheDocument();
    }
  });

  it("shows the directory menu for mouse right-click at compact width", async () => {
    installViewport({ width: 800, coarse: false });
    renderList(makeList());

    fireEvent.contextMenu(screen.getByText("This folder is empty."), { button: 2, clientX: 10, clientY: 10 });

    expect(await screen.findByRole("menuitem", { name: "Info" })).toBeVisible();
    if (label === "owner") {
      expect(screen.getByRole("menuitem", { name: "New Folder" })).toBeVisible();
    } else {
      expect(screen.queryByRole("menuitem", { name: "New Folder" })).not.toBeInTheDocument();
    }
  });

  it("suppresses the directory menu for touch at mobile width", () => {
    installViewport({ width: 375, coarse: true });
    renderList(makeList());

    touchContextMenu(screen.getByText("This folder is empty."));

    expect(screen.queryByRole("menuitem", { name: "New Folder" })).not.toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: "Info" })).not.toBeInTheDocument();
  });

  it("retains normal desktop right-click menus", async () => {
    installViewport({ width: 1280, coarse: false });
    renderList(makeList());

    fireEvent.contextMenu(screen.getByText("This folder is empty."), { button: 2, clientX: 10, clientY: 10 });

    expect(await screen.findByRole("menuitem", { name: "Info" })).toBeVisible();
    expect(screen.getByRole("menuitem", { name: "New Folder" })).toBeVisible();
  });
});

describe.each([
  ["owner", ownerList],
  ["guest", guestList],
] as const)("%s row context menus", (label, makeList) => {
  it.each([375, 800])("opens a row menu with a mouse at %ipx width", async (width) => {
    installViewport({ width, coarse: false });
    renderList(makeList(makeListing([makeFile("Visible.txt")])));

    const row = document.getElementById("file-item-0");
    if (!row) throw new Error("Expected file row");
    fireEvent.pointerDown(row, { pointerType: "mouse", button: 2 });
    fireEvent.contextMenu(row, { button: 2, clientX: 10, clientY: 10 });

    expect(await screen.findByRole("menuitem", { name: "Info" })).toBeVisible();
  });

  it("groups rename and delete with cut/copy/paste using single separators", async () => {
    installViewport({ width: 1280, coarse: false });
    renderList(makeList(makeListing([makeFile("Folder", "dir")])));

    openRowContextMenu();
    await screen.findByRole("menuitem", { name: "Info" });

    expect(menuStructure()).toEqual(
      label === "owner"
        ? [
            "Open",
            "---",
            "Cut",
            "Copy",
            "Paste",
            "Rename",
            "Delete",
            "---",
            "Download All",
            "Pin to sidebar",
            "Share",
            "---",
            "Info",
          ]
        : [
            "Open",
            "---",
            "Cut",
            "Copy",
            "Paste",
            "Rename",
            "Delete",
            "---",
            "Download All",
            "---",
            "Info",
          ],
    );
  });

  it("omits rename and extra separators for a multi-selection", async () => {
    installViewport({ width: 1280, coarse: false });
    const items = makeListing([makeFile("Visible.txt"), makeFile("Other.txt")]);
    renderList(makeList(items, { selectedItems: new Set(["Visible.txt", "Other.txt"]) }));

    openRowContextMenu();
    await screen.findByRole("menuitem", { name: "Info" });

    expect(menuStructure()).toEqual([
      "Cut",
      "Copy",
      "Paste",
      "Delete",
      "---",
      "Download selected",
      "---",
      "Info",
    ]);
  });

  it("suppresses row menus for touch contextmenu events", () => {
    installViewport({ width: 375, coarse: true });
    renderList(makeList(makeListing([makeFile("Visible.txt")])));

    const row = document.getElementById("file-item-0");
    if (!row) throw new Error("Expected file row");
    fireEvent.pointerDown(row, { pointerType: "touch", button: 0 });
    fireEvent.touchStart(row);
    fireEvent.contextMenu(row, { button: 0, clientX: 10, clientY: 10 });
    fireEvent.touchEnd(row, { changedTouches: [{ clientX: 0, clientY: 0 }] });

    expect(screen.queryByRole("menuitem", { name: "Info" })).not.toBeInTheDocument();
  });

  it("triggers long-press selection and suppresses the synthetic click on touch", () => {
    vi.useFakeTimers();
    installViewport({ width: 375, coarse: true });
    const onFileContextMenu = vi.fn();
    const onFileClick = vi.fn();
    renderList(makeList(makeListing([makeFile("Visible.txt")]), {
      onFileContextMenu,
      onFileClick,
    }));

    const row = document.getElementById("file-item-0");
    if (!row) throw new Error("Expected file row");
    fireEvent.touchStart(row);
    act(() => { vi.advanceTimersByTime(500); });

    expect(onFileContextMenu).toHaveBeenCalledTimes(1);
    expect(onFileContextMenu).toHaveBeenCalledWith(expect.objectContaining({ name: "Visible.txt" }), 0);

    fireEvent.click(row);
    expect(onFileClick).not.toHaveBeenCalled();
  });
});
