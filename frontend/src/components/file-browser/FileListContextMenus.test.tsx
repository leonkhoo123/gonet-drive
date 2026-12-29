import { fireEvent, render, screen } from "@testing-library/react";
import type { ReactElement } from "react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ItemsResponse } from "@/api/api-file";
import { PreferencesProvider } from "@/context/PreferencesContext";
import HomeFileList from "@/components/home/HomeFileList";
import ShareFileList from "@/components/share/ShareFileList";

const emptyListing: ItemsResponse = {
  path: "/",
  items: [],
  folder_count: 0,
  file_count: 0,
  count: 0,
  is_single_file: false,
};

function mockLayout(isMobile: boolean, isCoarse: boolean) {
  Object.defineProperty(window, "innerWidth", { configurable: true, writable: true, value: isMobile ? 375 : 1280 });
  vi.stubGlobal("matchMedia", vi.fn((query: string) => ({
    matches: query.includes("max-width") ? isMobile : query.includes("coarse") ? isCoarse : false,
    media: query,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  })));
}

function renderList(list: ReactElement) {
  return render(
    <MemoryRouter>
      <PreferencesProvider>{list}</PreferencesProvider>
    </MemoryRouter>,
  );
}

function ownerList() {
  const noop = vi.fn();
  return (
    <HomeFileList
      isLoading={false}
      error={false}
      items={emptyListing}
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
    />
  );
}

function guestList() {
  const noop = vi.fn();
  return (
    <ShareFileList
      isLoading={false}
      error={false}
      items={emptyListing}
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
    />
  );
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

describe.each([
  ["owner", ownerList],
  ["guest", guestList],
] as const)("%s directory context menus", (_label, makeList) => {
  it("does not mount a desktop directory menu in a fine-pointer mobile layout", () => {
    mockLayout(true, false);
    renderList(makeList());

    fireEvent.contextMenu(screen.getByText("This folder is empty."), { button: 2, clientX: 10, clientY: 10 });

    expect(screen.queryByRole("menuitem", { name: "New Folder" })).not.toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: "Info" })).not.toBeInTheDocument();
  });

  it("retains normal desktop right-click menus", async () => {
    mockLayout(false, false);
    renderList(makeList());

    fireEvent.contextMenu(screen.getByText("This folder is empty."), { button: 2, clientX: 10, clientY: 10 });

    expect(await screen.findByRole("menuitem", { name: "Info" })).toBeVisible();
    expect(screen.getByRole("menuitem", { name: "New Folder" })).toBeVisible();
  });
});
