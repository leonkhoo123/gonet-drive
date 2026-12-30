import { render, within } from "@testing-library/react";
import type { ComponentProps, ReactElement } from "react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ItemsResponse } from "@/api/api-file";
import { PreferencesProvider } from "@/context/PreferencesContext";
import FileSearchBar from "@/components/home/FileSearchBar";
import HomeFileList from "@/components/home/HomeFileList";
import ShareFileList from "@/components/share/ShareFileList";
import { installViewport } from "@/test/pageTestUtils";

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

function ownerList(overrides: OwnerOverrides = {}) {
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
      {...overrides}
    />
  );
}

const listVariants = [
  { name: "guest list", renderList: (overrides: GuestOverrides) => guestList(overrides) },
  { name: "owner list", renderList: (overrides: OwnerOverrides) => ownerList(overrides) },
];

function renderHeaderAndSearch(
  variant: (typeof listVariants)[number],
  viewMode: "list" | "grid",
  isSearchOpen: boolean,
) {

  localStorage.setItem("preferences_viewMode", viewMode);
  const view = renderList(
    variant.renderList({
      isSearchOpen,
      ...(isSearchOpen
        ? {
            searchQuery: "report",
            onSearchQueryChange: vi.fn(),
            onToggleSearchCaseSensitive: vi.fn(),
            onSearchClose: vi.fn(),
          }
        : {}),
    }) as ReactElement,
  );
  const header = view.container.querySelector("[data-desktop-file-header]");
  expect(header).not.toBeNull();
  const headerClassName = header?.getAttribute("class") ?? "";
  const input = view.container.querySelector("[data-file-search-input]");
  const caseToggle = view.container.querySelector("[data-file-search-case-toggle]");
  const close = view.container.querySelector("[data-file-search-close]");
  return { headerClassName, input, caseToggle, close };
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

describe.each(listVariants)("desktop $name file list header", (variant) => {
  beforeEach(() => {
    installViewport({ width: 1280, coarse: false });
  });

  it("keeps a fixed header height across list, grid, and search states", () => {
    const classes = [
      renderHeaderAndSearch(variant, "list", false).headerClassName,
      renderHeaderAndSearch(variant, "grid", false).headerClassName,
      renderHeaderAndSearch(variant, "list", true).headerClassName,
      renderHeaderAndSearch(variant, "grid", true).headerClassName,
    ];

    for (const className of classes) {
      expect(className).toContain("md:h-9");
      expect(className).toContain("md:pointer-coarse:h-11");
      expect(className).toContain("md:py-0");
      expect(className).not.toContain("md:py-2");
    }
    expect(new Set(classes).size).toBe(1);
  });

  it("sizes desktop search controls compactly for mouse and larger for coarse pointers", () => {
    const { input, caseToggle, close } = renderHeaderAndSearch(variant, "list", true);

    expect(input).not.toBeNull();
    expect(input).toHaveClass("md:h-7", "md:pointer-coarse:h-10");
    expect(caseToggle).not.toBeNull();
    expect(caseToggle).toHaveClass("md:h-7", "md:pointer-coarse:h-10", "md:pointer-coarse:min-w-10");
    expect(close).not.toBeNull();
    expect(close).toHaveClass("md:h-7", "md:w-7", "md:pointer-coarse:h-10", "md:pointer-coarse:w-10");
  });
});

describe.each(listVariants)("compact $name file list controls", (variant) => {
  beforeEach(() => {
    installViewport({ width: 800, coarse: true });
  });

  it.each<"list" | "grid">(["list", "grid"])("floats the mobile sort control without a header row in %s mode", (viewMode) => {
    localStorage.setItem("preferences_viewMode", viewMode);
    const view = renderList(variant.renderList({}) as ReactElement);
    const header = view.container.querySelector<HTMLElement>("[data-desktop-file-header]");
    const controls = view.container.querySelector<HTMLElement>("[data-compact-file-controls]");
    expect(header).not.toBeInTheDocument();
    expect(controls).not.toBeNull();
    if (!controls) return;

    expect(controls).toHaveClass("absolute", "top-0", "z-30", "items-end");
    expect(within(controls).getByRole("button", { name: /Sort files by Name/ })).toBeInTheDocument();
    expect(within(controls).queryByText("Last Modified")).not.toBeInTheDocument();
    expect(within(controls).queryByText("Sort by:")).not.toBeInTheDocument();

    const spacer = view.container.querySelector<HTMLElement>("[data-compact-controls-spacer]");
    expect(spacer).not.toBeNull();
    expect(spacer).toHaveStyle({ height: "40px" });
  });

  it("hides compact controls while loading or in error state", () => {
    localStorage.setItem("preferences_viewMode", "list");
    const loadingView = renderList(variant.renderList({ isLoading: true, error: false }) as ReactElement);
    expect(loadingView.container.querySelector("[data-compact-file-controls]")).not.toBeInTheDocument();
    loadingView.unmount();

    const errorView = renderList(variant.renderList({ isLoading: false, error: true }) as ReactElement);
    expect(errorView.container.querySelector("[data-compact-file-controls]")).not.toBeInTheDocument();
  });

  it("floats search instead of the sort button and hides sort when scrolled", () => {
    localStorage.setItem("preferences_viewMode", "list");
    const noop = vi.fn();
    const view = renderList(
      variant.renderList({
        isSearchOpen: true,
        searchQuery: "report",
        onSearchQueryChange: noop,
        onToggleSearchCaseSensitive: noop,
        onSearchClose: noop,
      }) as ReactElement,
    );
    const controls = view.container.querySelector<HTMLElement>("[data-compact-file-controls]");
    expect(controls).not.toBeNull();
    if (!controls) return;
    expect(within(controls).getByPlaceholderText("Search this folder...")).toBeInTheDocument();
    expect(within(controls).queryByRole("button", { name: /Sort files by/ })).not.toBeInTheDocument();

    const scrolledView = renderList(variant.renderList({ isSearchOpen: false, isScrolled: true }) as ReactElement);
    const scrolledControls = scrolledView.container.querySelector<HTMLElement>("[data-compact-file-controls]");
    expect(scrolledControls).not.toBeNull();
    if (!scrolledControls) return;
    expect(within(scrolledControls).queryByRole("button", { name: /Sort files by/ })).not.toBeInTheDocument();
  });
});

describe("desktop file list header column labels", () => {
  beforeEach(() => {
    installViewport({ width: 1280, coarse: false });
  });

  it.each(listVariants)("keeps sortable column labels on desktop for $name list", (variant) => {
    localStorage.setItem("preferences_viewMode", "list");
    const view = renderList(variant.renderList({}) as ReactElement);
    const header = view.container.querySelector<HTMLElement>("[data-desktop-file-header]");
    expect(header).not.toBeNull();
    if (!header) return;

    expect(within(header).getByText("Name")).toBeInTheDocument();
    expect(within(header).getByText("Size")).toBeInTheDocument();
    expect(within(header).getByText("Last Modified")).toBeInTheDocument();
  });
});

describe("FileSearchBar mobile sizing", () => {
  beforeEach(() => {
    installViewport({ width: 375, coarse: true });
  });

  it("keeps the mobile h-10 controls and gates coarse sizing to md+", () => {
    const { container } = render(
      <FileSearchBar
        query=""
        caseSensitive={false}
        onQueryChange={vi.fn()}
        onToggleCaseSensitive={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    const controls = [
      container.querySelector("[data-file-search-input]"),
      container.querySelector("[data-file-search-case-toggle]"),
      container.querySelector("[data-file-search-close]"),
    ];

    expect(controls[0]).toHaveClass("h-10");
    expect(controls[1]).toHaveClass("h-10");
    expect(controls[2]).toHaveClass("h-10", "w-10");
    for (const control of controls) {
      expect(control).not.toBeNull();
      const classes = Array.from(control?.classList ?? []);
      expect(classes.filter(className => className.includes("pointer-coarse:") && !className.startsWith("md:"))).toEqual([]);
    }
  });
});
