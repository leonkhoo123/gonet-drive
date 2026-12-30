import { fireEvent, screen, waitFor } from "@testing-library/react";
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

  it("shows the service name in the mobile top header at the share root and keeps it in the share menu", async () => {
    const user = userEvent.setup();
    installViewport({ width: 375 });
    renderShareMobileChrome();

    expect(await screen.findByRole("button", { name: "More options" })).toBeVisible();
    expect(document.querySelector('img[alt="Logo"]')).not.toBeNull();
    const headerServerName = document.querySelector("[data-mobile-server-name]");
    expect(headerServerName).not.toBeNull();
    expect(headerServerName).toHaveTextContent("Test Drive");

    await user.click(screen.getByRole("button", { name: "More options" }));
    expect(await screen.findByText("Test Drive", { selector: "[data-share-service-name]" })).toBeVisible();
    const labelRow = document.querySelector("[data-share-service-name]")?.parentElement;
    expect(labelRow).not.toBeNull();
    expect(labelRow?.querySelector("svg.lucide-cloud")).not.toBeNull();
    expect(labelRow?.querySelector("svg.lucide-users")).toBeNull();
  });

  it("falls back to the folder icon when the root logo fails to load", async () => {
    installViewport({ width: 375 });
    renderShareMobileChrome();

    expect(await screen.findByRole("button", { name: "More options" })).toBeVisible();
    const logo = document.querySelector('img[alt="Logo"]');
    expect(logo).not.toBeNull();
    if (!logo) throw new Error("Root logo image not found");
    fireEvent.error(logo);
    expect(document.querySelector('img[alt="Logo"]')).toBeNull();
    const leftControl = document.querySelector("[data-mobile-left-control]");
    expect(leftControl?.querySelector("svg.lucide-folder-open")).not.toBeNull();
  });

  it("renders a back button and no header server name on a nested share path", async () => {
    installViewport({ width: 375 });
    renderShareMobileChrome({ currentPath: "/Documents" });

    expect(await screen.findByRole("button", { name: "More options" })).toBeVisible();
    const backButton = screen.getByRole("button", { name: "Back to parent share folder" });
    expect(backButton).toBeVisible();
    expect(backButton.querySelector("svg.lucide-chevron-left")).not.toBeNull();
    expect(document.querySelector("[data-mobile-server-name]")).toBeNull();
  });

  it("renders the file icon and header name for a single-file root", async () => {
    installViewport({ width: 375 });
    renderShareMobileChrome({ isSingleFile: true });

    expect(await screen.findByRole("button", { name: "More options" })).toBeVisible();
    const leftControl = document.querySelector("[data-mobile-left-control]");
    expect(leftControl?.querySelector("svg.lucide-file")).not.toBeNull();
    expect(document.querySelector("[data-mobile-server-name]")).toHaveTextContent("Test Drive");
  });

  it("renders the trash icon and header name for a recycle-bin root", async () => {
    installViewport({ width: 375 });
    renderShareMobileChrome({ isRecycleBin: true });

    expect(await screen.findByRole("button", { name: "More options" })).toBeVisible();
    const leftControl = document.querySelector("[data-mobile-left-control]");
    expect(leftControl?.querySelector("svg.lucide-trash2")).not.toBeNull();
    expect(document.querySelector("[data-mobile-server-name]")).toHaveTextContent("Test Drive");
  });
});
