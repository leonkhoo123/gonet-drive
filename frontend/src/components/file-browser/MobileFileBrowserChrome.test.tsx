import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Button } from "@/components/ui/button";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import {
  MobileFileBrowserChrome,
  type MobileFileSearchProps,
} from "./MobileFileBrowserChrome";
import type { MobileSortProps } from "./MobileSortControl";

function renderChrome(overrides: Partial<React.ComponentProps<typeof MobileFileBrowserChrome>> = {}) {
  const searchProps: MobileFileSearchProps = {
    query: "",
    caseSensitive: false,
    onQueryChange: vi.fn(),
    onToggleCaseSensitive: vi.fn(),
    onClose: vi.fn(),
  };
  const sortProps: MobileSortProps = {
    sortField: "name",
    sortOrder: "asc",
    setSortField: vi.fn(),
    setSortOrder: vi.fn(),
  };
  const callbacks = {
    onToggleSelectAll: vi.fn(),
    onCancelSelection: vi.fn(),
    onSearchOpen: vi.fn(),
    onNavigate: vi.fn(),
    onChromeHeightChange: vi.fn(),
    onOpenSidebar: vi.fn(),
  };

  const props: React.ComponentProps<typeof MobileFileBrowserChrome> = {
    isScrolled: false,
    isSelectionMode: false,
    selectedCount: 0,
    visibleCount: 2,
    allVisibleSelected: false,
    leftControl: <Button onClick={callbacks.onOpenSidebar}>Open sidebar</Button>,
    rootLabel: "Home",
    rootIcon: <span aria-hidden="true">H</span>,
    breadcrumbSegments: [{ label: "Documents", path: "/Documents", isCurrent: true }],
    isSearchOpen: false,
    searchProps,
    sortProps,
    menuContent: <DropdownMenuItem>Select</DropdownMenuItem>,
    ...callbacks,
    ...overrides,
  };

  const view = render(<MobileFileBrowserChrome {...props} />);
  return { ...view, callbacks, props };
}

describe("MobileFileBrowserChrome", () => {
  it("shows owner sidebar, search, full breadcrumb and compact sort chrome", async () => {
    const user = userEvent.setup();
    const { callbacks, props } = renderChrome();

    expect(screen.getByRole("button", { name: "Open sidebar" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Home" })).not.toHaveAttribute("aria-current");
    expect(screen.getByRole("button", { name: "Documents" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("button", { name: /Sort files by Name/ })).toBeVisible();
    expect(screen.getByRole("button", { name: /Sort files by Name/ })).toHaveClass("h-9", "rounded-full", "text-sm");
    expect(screen.getByRole("button", { name: /Sort files by Name/ })).not.toHaveClass("rounded-md", "border");
    expect(screen.getByRole("banner")).toHaveAttribute("data-scrolled", "false");
    expect(screen.getByRole("banner").querySelector("[data-mobile-left-control]")).toHaveClass("bg-transparent", "shadow-none");
    expect(screen.getByRole("banner").querySelector("[data-mobile-right-controls]")).toHaveClass("bg-transparent", "shadow-none");
    expect(screen.getByRole("banner").querySelector("[data-mobile-breadcrumb]")).toHaveClass("rounded-full", "mobile-chrome-surface");
    expect(screen.getByRole("banner").querySelector("[data-mobile-breadcrumb]")).not.toHaveClass("shadow-none", "shadow-md");
    const currentSegment = screen.getByRole("button", { name: "Documents" });
    expect(currentSegment).toHaveClass("font-medium", "text-primary", "text-[15px]", "items-center", "leading-5");
    expect(currentSegment).not.toHaveClass("font-semibold", "text-base", "leading-6");
    expect(screen.getByRole("button", { name: "Home" })).toHaveClass("font-normal", "text-[15px]", "items-center", "leading-5");
    expect(currentSegment).not.toHaveClass("bg-primary/10");

    await user.click(screen.getByRole("button", { name: "Open sidebar" }));
    await user.click(screen.getByRole("button", { name: "Search this folder" }));
    expect(callbacks.onOpenSidebar).toHaveBeenCalledOnce();
    expect(callbacks.onSearchOpen).toHaveBeenCalledOnce();

    props.onNavigate("/Documents");
    expect(callbacks.onNavigate).toHaveBeenCalledWith("/Documents");
  });

  it("hides the sort row when scrolled but retains floating search and More controls", () => {
    const { rerender, props } = renderChrome();

    rerender(<MobileFileBrowserChrome {...props} isScrolled />);
    expect(screen.getByRole("banner")).toHaveAttribute("data-scrolled", "true");
    expect(screen.queryByRole("button", { name: /Sort files by/ })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Search this folder" })).toBeVisible();
    expect(screen.getByRole("button", { name: "More options" })).toBeVisible();
    expect(screen.getByRole("banner").querySelector("[data-mobile-left-control]")).toHaveClass("mobile-chrome-surface", "border-border/60");
    expect(screen.getByRole("banner").querySelector("[data-mobile-right-controls]")).toHaveClass("rounded-full", "mobile-chrome-surface", "border-border/60");
    expect(screen.getByRole("banner").querySelector("[data-mobile-breadcrumb]")).toHaveClass("mobile-chrome-surface");
    expect(screen.getByRole("banner").querySelector("[data-mobile-breadcrumb]")).not.toHaveClass("shadow-md");
    expect(screen.getByRole("banner").querySelector("[data-mobile-left-control]")).not.toHaveClass("shadow-md");
    expect(screen.getByRole("banner").querySelector("[data-mobile-right-controls]")).not.toHaveClass("shadow-md");
  });

  it("renders zero-item Select mode with Cancel, disabled sort and visible-item select-all", async () => {
    const user = userEvent.setup();
    const { callbacks } = renderChrome({ isSelectionMode: true });

    expect(screen.getByText("0 selected")).toBeVisible();
    expect(screen.getByText("0 selected")).toHaveClass("pr-4", "text-base", "leading-6");
    expect(screen.getByRole("button", { name: "Cancel" })).toHaveClass("text-base");
    expect(screen.getByRole("button", { name: /Sort files by Name/ })).toBeVisible();
    expect(screen.getByRole("button", { name: /Sort files by Name/ })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Cancel" })).toBeVisible();
    expect(screen.queryByRole("button", { name: "Open sidebar" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Search this folder" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "More options" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Back to parent share folder" })).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Select all visible items" }));
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(callbacks.onToggleSelectAll).toHaveBeenCalledOnce();
    expect(callbacks.onCancelSelection).toHaveBeenCalledOnce();
  });

  it("reflects all-visible-selected without adding search or folder menus to selection", () => {
    renderChrome({
      isSelectionMode: true,
      selectedCount: 1,
      allVisibleSelected: true,
      isSearchOpen: true,
    });

    expect(screen.getByRole("button", { name: "Deselect all visible items" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText("1 selected")).toBeVisible();
    expect(screen.queryByPlaceholderText("Search this folder...")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "More options" })).not.toBeInTheDocument();
  });

  it("hides the selected suffix and never shows a partial-selection minus when scrolled", () => {
    const { rerender, props } = renderChrome({ isSelectionMode: true, selectedCount: 2 });

    expect(screen.getByText("2 selected")).toBeVisible();
    const selectAllButton = screen.getByRole("button", { name: "Select all visible items" });
    expect(selectAllButton).not.toHaveAttribute("aria-pressed", "true");
    expect(selectAllButton.querySelector("svg")).toBeNull();

    rerender(<MobileFileBrowserChrome {...props} isScrolled />);
    expect(screen.queryByText("2 selected")).not.toBeInTheDocument();
    expect(screen.getByText("2")).toBeVisible();
    expect(screen.queryByRole("button", { name: /Sort files by/ })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Select all visible items" }).querySelector("svg")).toBeNull();
    expect(screen.getByRole("button", { name: "Cancel" })).toBeVisible();
  });

  it("shows the server name beside the left control only when not scrolled or selecting", () => {
    const { rerender, props } = renderChrome({ serverName: "Test Drive" });

    expect(screen.getByText("Test Drive")).toBeVisible();
    expect(screen.getByText("Test Drive")).toHaveClass("text-lg");

    rerender(<MobileFileBrowserChrome {...props} serverName="Test Drive" isScrolled />);
    expect(screen.queryByText("Test Drive")).not.toBeInTheDocument();

    rerender(<MobileFileBrowserChrome {...props} serverName="Test Drive" isSelectionMode />);
    expect(screen.queryByText("Test Drive")).not.toBeInTheDocument();
  });

  it("keeps the scrolled top fade height stable while search is open", () => {
    const { rerender, props } = renderChrome({ isScrolled: true });

    expect(document.querySelector(".mobile-top-fade")).toHaveClass("h-[calc(100%+1.5rem)]");

    rerender(<MobileFileBrowserChrome {...props} isScrolled isSearchOpen />);
    const input = screen.getByPlaceholderText("Search this folder...");
    expect(input).toBeVisible();
    expect(input.closest(".mobile-chrome-surface")).toHaveClass("mb-2");
    expect(document.querySelector(".mobile-top-fade")).toHaveClass(
      "h-[calc(100%-3.75rem+1.5rem)]",
    );
  });

  it("keeps the existing search input usable in the normal header", () => {
    renderChrome({ isSearchOpen: true });
    const input = screen.getByPlaceholderText("Search this folder...");
    expect(input).toBeVisible();
    expect(input.closest(".mobile-chrome-surface")).toHaveClass(
      "rounded-full",
      "border",
      "border-border/40",
      "mobile-chrome-surface",
      "mb-2",
    );
  });

  it("lets blank header taps reach the existing outside-selection reset", () => {
    const outsideTap = vi.fn();
    const { props, rerender } = renderChrome({ isSelectionMode: true });

    rerender(<div onClick={outsideTap}><MobileFileBrowserChrome {...props} /></div>);
    fireEvent.click(screen.getByText("0 selected"));
    expect(outsideTap).toHaveBeenCalledOnce();
  });

  it("retains the guest Back control in the normal header only", () => {
    renderChrome({ leftControl: <Button>Back to parent share folder</Button> });

    expect(screen.getByRole("button", { name: "Back to parent share folder" })).toBeVisible();
  });
});
