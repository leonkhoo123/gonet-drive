import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ShareMobileBrowserChrome } from "./ShareMobileBrowserChrome";
import { installViewport, renderPage } from "@/test/pageTestUtils";

function renderShareMobileChrome(overrides: Partial<React.ComponentProps<typeof ShareMobileBrowserChrome>> = {}) {
  return renderPage(
    <ShareMobileBrowserChrome
      currentPath="/"
      serviceName="Test Drive"
      authority="view"
      isSingleFile={false}
      isRecycleBin={false}
      isFolderEmpty={false}
      isRefreshing={false}
      isHealthConnected
      isWsConnected
      isScrolled={false}
      isSelectionMode={false}
      selectedCount={0}
      visibleCount={0}
      allVisibleSelected={false}
      clipboardItemsCount={0}
      clipboardOperation={null}
      onBack={vi.fn()}
      onEnterSelectionMode={vi.fn()}
      onCancelSelection={vi.fn()}
      onToggleSelectAll={vi.fn()}
      onRefresh={vi.fn()}
      onPaste={vi.fn()}
      onDownload={vi.fn()}
      onProperties={vi.fn()}
      sortProps={{
        sortField: "name",
        sortOrder: "asc",
        setSortField: vi.fn(),
        setSortOrder: vi.fn(),
      }}
      isSearchOpen={false}
      onSearchOpen={vi.fn()}
      searchProps={{
        query: "",
        caseSensitive: false,
        onQueryChange: vi.fn(),
        onToggleCaseSensitive: vi.fn(),
        onClose: vi.fn(),
      }}
      onChromeHeightChange={vi.fn()}
      {...overrides}
    />,
    ["/share/abc/home"],
  );
}

describe("ShareMobileBrowserChrome", () => {
  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem("preferences_viewMode", "grid");
  });

  it("toggles between grid and list view from the More menu", async () => {
    const user = userEvent.setup();
    installViewport({ width: 375 });
    renderShareMobileChrome();

    await user.click(await screen.findByRole("button", { name: "More options" }));
    expect(screen.getByRole("menuitem", { name: "Select" })).toBeVisible();
    expect(screen.getByRole("menuitem", { name: "Refresh" })).toBeVisible();
    await user.click(screen.getByRole("menuitem", { name: "List view" }));
    await waitFor(() => { expect(localStorage.getItem("preferences_viewMode")).toBe("list"); });

    await user.click(screen.getByRole("button", { name: "More options" }));
    await user.click(await screen.findByRole("menuitem", { name: "Grid view" }));
    await waitFor(() => { expect(localStorage.getItem("preferences_viewMode")).toBe("grid"); });
  });

  it("hides the service name in the mobile top header but keeps it in the share menu", async () => {
    const user = userEvent.setup();
    installViewport({ width: 375 });
    renderShareMobileChrome();

    expect(await screen.findByRole("button", { name: "More options" })).toBeVisible();
    expect(document.querySelector("[data-mobile-server-name]")).toBeNull();
    expect(screen.queryByText("Test Drive")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "More options" }));
    expect(await screen.findByText("Test Drive")).toBeVisible();
  });
});
