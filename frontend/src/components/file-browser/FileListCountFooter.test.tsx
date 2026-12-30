import { render, screen } from "@testing-library/react";
import { useState } from "react";
import type { ComponentProps, ReactElement } from "react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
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

function expectNoCountsAndSpacer(container: HTMLElement) {
  expect(screen.queryByText(/folder\(s\)|file\(s\)|item\(s\)|matching of/)).not.toBeInTheDocument();
  const spacer = container.querySelector("[data-file-list-footer-spacer]");
  expect(spacer).not.toBeNull();
  expect(spacer).toHaveAttribute("aria-hidden", "true");
  expect(spacer).toBeVisible();
  expect(spacer?.textContent).toBe("");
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
  { name: "owner list", renderList: (overrides: OwnerOverrides | GuestOverrides) => ownerList(overrides) },
  { name: "guest list", renderList: (overrides: OwnerOverrides | GuestOverrides) => guestList(overrides) },
];

const viewports = [
  { name: "mobile", width: 375, showsCounts: false },
  { name: "compact", width: 800, showsCounts: false },
  { name: "desktop", width: 1280, showsCounts: true },
];

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  localStorage.setItem("preferences_viewMode", "grid");
});

describe.each(listVariants)("$name counts footer", (variant) => {
  describe.each(viewports)("at $name viewport", (viewport) => {
    beforeEach(() => {
      installViewport({ width: viewport.width, coarse: viewport.width < 1024 });
    });

    it("shows the folder/file counts only on desktop", () => {
      const { container } = renderList(variant.renderList({}));

      if (viewport.showsCounts) {
        expect(screen.getByText("1 folder(s), 2 file(s), total 3 item(s)")).toBeVisible();
        expect(container.querySelector("[data-file-list-footer-spacer]")).toBeNull();
      } else {
        expectNoCountsAndSpacer(container);
      }
    });

    it("shows search matching counts only on desktop", () => {
      const { container } = renderList(variant.renderList({
        searchQuery: "Report",
        items: makeListing(
          [makeFile("Report.pdf"), makeFile("Notes.txt")],
          { count: 3, folder_count: 1, file_count: 2 },
        ),
      }));

      if (viewport.showsCounts) {
        expect(screen.getByText("2 matching of 3 item(s)")).toBeVisible();
        expect(container.querySelector("[data-file-list-footer-spacer]")).toBeNull();
      } else {
        expectNoCountsAndSpacer(container);
      }
    });

    it("shows the empty-folder footer only on desktop", () => {
      const { container } = renderList(variant.renderList({
        items: makeListing([]),
      }));

      expect(screen.getByText("This folder is empty.")).toBeVisible();
      if (viewport.showsCounts) {
        expect(screen.getByText("0 folder(s), 0 file(s), total 0 item(s)")).toBeVisible();
        expect(container.querySelector("[data-file-list-footer-spacer]")).toBeNull();
      } else {
        expectNoCountsAndSpacer(container);
      }
    });

    it("shows the search no-match footer only on desktop", () => {
      const { container } = renderList(variant.renderList({
        searchQuery: "Missing",
        items: makeListing([], { count: 3, folder_count: 1, file_count: 2 }),
      }));

      expect(screen.getByText(/No items match/)).toBeVisible();
      if (viewport.showsCounts) {
        expect(screen.getByText("0 matching of 3 item(s)")).toBeVisible();
        expect(container.querySelector("[data-file-list-footer-spacer]")).toBeNull();
      } else {
        expectNoCountsAndSpacer(container);
      }
    });
  });
});

describe("owner list virtualized list view", () => {
  beforeEach(() => {
    localStorage.setItem("preferences_viewMode", "list");
  });

  describe.each(viewports)("at $name viewport", (viewport) => {
    beforeEach(() => {
      installViewport({ width: viewport.width, coarse: viewport.width < 1024 });
      vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(600);
    });

    it("renders virtualized rows and only shows footer counts on desktop", () => {
      const { container } = renderList(<OwnerListWithScroll />);

      expect(screen.getByText("Documents")).toBeVisible();
      expect(screen.getByText("Report.pdf")).toBeVisible();
      expect(screen.getByText("Notes.txt")).toBeVisible();

      if (viewport.showsCounts) {
        expect(screen.getByText("1 folder(s), 2 file(s), total 3 item(s)")).toBeVisible();
        expect(container.querySelector("[data-file-list-footer-spacer]")).toBeNull();
      } else {
        expectNoCountsAndSpacer(container);
      }
    });
  });
});
