import { useState } from "react";
import { act, render } from "@testing-library/react";
import type { ComponentProps, ReactElement } from "react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ItemsResponse } from "@/api/api-file";
import { PreferencesProvider } from "@/context/PreferencesContext";
import HomeFileList from "@/components/home/HomeFileList";
import ShareFileList from "@/components/share/ShareFileList";
import { installViewport, makeFile, makeListing } from "@/test/pageTestUtils";

type OwnerOverrides = Partial<ComponentProps<typeof HomeFileList>>;
type GuestOverrides = Partial<ComponentProps<typeof ShareFileList>>;

const listing: ItemsResponse = makeListing([
  makeFile("Documents", "dir"),
  makeFile("Report.pdf"),
  makeFile("Notes.txt"),
]);

function renderList(list: ReactElement) {
  return render(
    <MemoryRouter>
      <PreferencesProvider>{list}</PreferencesProvider>
    </MemoryRouter>,
  );
}

function ownerList(overrides: OwnerOverrides = {}) {
  const noop = vi.fn();
  return (
    <HomeFileList
      isLoading={false}
      error={false}
      items={listing}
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

function guestList(overrides: GuestOverrides = {}) {
  const noop = vi.fn();
  return (
    <ShareFileList
      isLoading={false}
      error={false}
      items={listing}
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

function OwnerListWithScroll({ overrides = {} }: { overrides?: OwnerOverrides }) {
  const [scrollElement, setScrollElement] = useState<HTMLDivElement | null>(null);
  return ownerList({ scrollElement, setScrollElement, ...overrides });
}

const listVariants = [
  {
    name: "owner",
    render: (overrides: OwnerOverrides | GuestOverrides, viewMode: "list" | "grid") => {
      localStorage.setItem("preferences_viewMode", viewMode);
      return <OwnerListWithScroll overrides={overrides} />;
    },
  },
  {
    name: "guest",
    render: (overrides: OwnerOverrides | GuestOverrides, viewMode: "list" | "grid") => {
      localStorage.setItem("preferences_viewMode", viewMode);
      return guestList(overrides);
    },
  },
];

function searchState(isSearchOpen: boolean) {
  return isSearchOpen
    ? {
        isSearchOpen: true,
        searchQuery: "Report",
        onSearchQueryChange: vi.fn(),
        onToggleSearchCaseSensitive: vi.fn(),
        onSearchClose: vi.fn(),
      }
    : { isSearchOpen: false };
}

function snapshot(container: HTMLElement) {
  const controls = container.querySelector<HTMLElement>("[data-compact-file-controls]");
  const firstRow = document.getElementById("file-item-0");
  const secondRow = document.getElementById("file-item-1");
  if (!controls || !firstRow || !secondRow) throw new Error("Expected controls and first two rows to render");
  return {
    controls: controls.getAttribute("class") ?? "",
    firstRow: firstRow.getAttribute("class") ?? "",
    secondRow: secondRow.getAttribute("class") ?? "",
  };
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe.each(listVariants)("$name compact search layout stability", (variant) => {
  beforeEach(() => {
    installViewport({ width: 800, coarse: true });
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(600);
  });

  it.each<"list" | "grid">(["list", "grid"])("keeps controls and %s rows stable across search open/closed at 800px", (viewMode) => {
    const closedOverrides = searchState(false);
    const openOverrides = searchState(true);
    const view = renderList(variant.render(closedOverrides, viewMode));
    const closed = snapshot(view.container);

    view.rerender(
      <MemoryRouter>
        <PreferencesProvider>{variant.render(openOverrides, viewMode)}</PreferencesProvider>
      </MemoryRouter>,
    );
    const open = snapshot(view.container);

    expect(view.container.querySelector("[data-desktop-file-header]")).not.toBeInTheDocument();
    expect(open.controls).toBe(closed.controls);
    expect(open.firstRow).toBe(closed.firstRow);
    expect(open.secondRow).toBe(closed.secondRow);
    if (viewMode === "list") {
      expect(open.firstRow).toContain("min-h-[62px]");
      expect(open.firstRow).toContain("pt-0");
      expect(open.firstRow).not.toContain("min-h-[68px]");
    }
  });
});

describe.each(listVariants)("$name mobile search spacing", (variant) => {
  beforeEach(() => {
    installViewport({ width: 375, coarse: true });
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(600);
  });

  it("keeps the #4 mobile search spacing on the first list row", () => {
    const view = renderList(variant.render(searchState(false), "list"));
    const closedRow = document.getElementById("file-item-0");
    expect(closedRow).toHaveClass("min-h-[62px]", "pt-0");

    view.rerender(
      <MemoryRouter>
        <PreferencesProvider>{variant.render(searchState(true), "list")}</PreferencesProvider>
      </MemoryRouter>,
    );
    const openRow = document.getElementById("file-item-0");
    expect(openRow).toHaveClass("min-h-[68px]", "py-2");
    expect(openRow).not.toHaveClass("min-h-[62px]", "pt-0");
  });
});

describe.each(listVariants)("$name search open across mobile to compact transition", (variant) => {
  it("retightens the first list row when the viewport becomes compact", () => {
    const viewport = installViewport({ width: 375, coarse: true });
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(600);
    renderList(variant.render(searchState(true), "list"));

    const mobileRow = document.getElementById("file-item-0");
    expect(mobileRow).toHaveClass("min-h-[68px]", "py-2");
    expect(mobileRow).not.toHaveClass("min-h-[62px]", "pt-0");

    act(() => { viewport.setViewport({ width: 800 }); });

    const compactRow = document.getElementById("file-item-0");
    expect(compactRow).toHaveClass("min-h-[62px]", "pt-0");
    expect(compactRow).not.toHaveClass("min-h-[68px]", "py-2");
  });
});
