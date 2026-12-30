import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MobileSelectionActions } from "./MobileSelectionActions";

function renderActions(overrides: Partial<React.ComponentProps<typeof MobileSelectionActions>> = {}) {
  const handlers = {
    onCut: vi.fn(),
    onCopy: vi.fn(),
    onDownload: vi.fn(),
    onDelete: vi.fn(),
    onRename: vi.fn(),
    onProperties: vi.fn(),
    onShare: vi.fn(),
    onTogglePin: vi.fn(),
  };
  render(
    <MobileSelectionActions
      mode={overrides.mode ?? "owner"}
      selectedCount={overrides.selectedCount ?? 1}
      {...handlers}
      {...overrides}
    />,
  );
  return handlers;
}

describe("MobileSelectionActions", () => {
  it("shows the complete owner action bar and keeps Delete beside More", async () => {
    const user = userEvent.setup();
    const handlers = renderActions({ selectedCount: 2 });

    expect(screen.getByRole("button", { name: "Cut selected items" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Copy selected items" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Download selected items" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Delete selected items" })).toBeVisible();
    expect(screen.getByRole("button", { name: "More selected item actions" })).toBeVisible();

    await user.click(screen.getByRole("button", { name: "Cut selected items" }));
    await user.click(screen.getByRole("button", { name: "Copy selected items" }));
    expect(handlers.onCut).toHaveBeenCalledOnce();
    expect(handlers.onCopy).toHaveBeenCalledOnce();

    await user.click(screen.getByRole("button", { name: "More selected item actions" }));
    expect(screen.queryByRole("menuitem", { name: "Rename" })).not.toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: "Info" })).toBeVisible();
    expect(screen.queryByRole("menuitem", { name: "Share" })).not.toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: "Pin" })).not.toBeInTheDocument();
  });

  it("shows a small visible label under each action icon", () => {
    renderActions({ selectedCount: 2 });

    for (const label of ["Cut", "Copy", "Download", "Delete", "More"]) {
      expect(screen.getByText(label)).toBeVisible();
    }
  });

  it("keeps the bottom toolbar vertically compact while preserving touch targets", () => {
    renderActions({ selectedCount: 2 });

    const toolbar = screen.getByRole("toolbar", { name: "Selected file actions" });
    expect(toolbar).toHaveClass("px-1", "py-0.5", "h-[3.25rem]", "w-[calc(100%-1.5rem)]", "max-w-sm", "justify-around");

    const buttons = screen.getAllByRole("button");
    expect(buttons).toHaveLength(5);
    for (const button of buttons) {
      expect(button).toHaveClass("h-11", "gap-0.5", "py-0");
      expect(button).not.toHaveClass("h-14");
    }
  });

  it("shows Download and More labels for read-only shares", () => {
    renderActions({ mode: "share-readonly" });

    expect(screen.getByText("Download")).toBeVisible();
    expect(screen.getByText("More")).toBeVisible();
    expect(screen.queryByText("Cut")).not.toBeInTheDocument();
    expect(screen.queryByText("Copy")).not.toBeInTheDocument();
    expect(screen.queryByText("Delete")).not.toBeInTheDocument();
  });

  it("enables owner single-item rename, pin and existing share actions", async () => {
    const user = userEvent.setup();
    const handlers = renderActions({ selectedFolderPath: "/docs" });

    await user.click(screen.getByRole("button", { name: "More selected item actions" }));
    expect(screen.getByRole("menuitem", { name: "Rename" })).toBeEnabled();
    expect(screen.getByRole("menuitem", { name: "Pin" })).toBeEnabled();
    expect(screen.getByRole("menuitem", { name: "Share" })).toBeEnabled();

    await user.click(screen.getByRole("menuitem", { name: "Pin" }));
    expect(handlers.onTogglePin).toHaveBeenCalledOnce();
  });

  it("preserves owner recycle-bin restrictions and permanent delete", async () => {
    const user = userEvent.setup();
    renderActions({ isRecycleBin: true });

    expect(screen.queryByRole("button", { name: "Cut selected items" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Copy selected items" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Download selected items" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Delete selected items permanently" })).toBeEnabled();

    await user.click(screen.getByRole("button", { name: "More selected item actions" }));
    expect(screen.getByRole("menuitem", { name: "Info" })).toBeVisible();
    expect(screen.queryByRole("menuitem", { name: "Rename" })).not.toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: "Share" })).not.toBeInTheDocument();
  });

  it("hides invalid modification controls when the recycle bin itself is selected", async () => {
    const user = userEvent.setup();
    renderActions({ isRecycleBinSelected: true });

    expect(screen.queryByRole("button", { name: "Cut selected items" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Copy selected items" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Download selected items" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Delete selected items" })).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "More selected item actions" }));
    expect(screen.getByRole("menuitem", { name: "Info" })).toBeVisible();
    expect(screen.queryByRole("menuitem", { name: "Rename" })).not.toBeInTheDocument();
  });

  it("uses real guest modify handlers without exposing pin or share", async () => {
    const user = userEvent.setup();
    const handlers = renderActions({ mode: "share-modify" });

    await user.click(screen.getByRole("button", { name: "Cut selected items" }));
    await user.click(screen.getByRole("button", { name: "Copy selected items" }));
    expect(handlers.onCut).toHaveBeenCalledOnce();
    expect(handlers.onCopy).toHaveBeenCalledOnce();

    await user.click(screen.getByRole("button", { name: "More selected item actions" }));
    expect(screen.getByRole("menuitem", { name: "Rename" })).toBeEnabled();
    expect(screen.getByRole("menuitem", { name: "Info" })).toBeEnabled();
    expect(screen.queryByRole("menuitem", { name: "Pin" })).not.toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: "Share" })).not.toBeInTheDocument();
  });

  it("applies recycle-bin restrictions to modify guests", async () => {
    const user = userEvent.setup();
    renderActions({ mode: "share-modify", isRecycleBin: true });

    expect(screen.getByRole("button", { name: "Delete selected items permanently" })).toBeVisible();
    expect(screen.queryByRole("button", { name: "Cut selected items" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Copy selected items" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Download selected items" })).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "More selected item actions" }));
    expect(screen.getByRole("menuitem", { name: "Info" })).toBeVisible();
    expect(screen.queryByRole("menuitem", { name: "Rename" })).not.toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: "Share" })).not.toBeInTheDocument();
  });

  it("hides every modification action for read-only and single-file shares", async () => {
    const user = userEvent.setup();
    renderActions({ mode: "share-readonly" });

    expect(screen.getByRole("button", { name: "Download selected items" })).toBeVisible();
    expect(screen.getByRole("button", { name: "More selected item actions" })).toBeVisible();
    expect(screen.queryByRole("button", { name: "Cut selected items" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Copy selected items" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Delete selected items" })).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "More selected item actions" }));
    expect(screen.getByRole("menuitem", { name: "Info" })).toBeEnabled();
    expect(screen.queryByRole("menuitem", { name: "Rename" })).not.toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: "Pin" })).not.toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: "Share" })).not.toBeInTheDocument();
  });

  it("keeps view/single-file guest surfaces to Download and Info", async () => {
    const user = userEvent.setup();
    const handlers = renderActions({ mode: "share-readonly", selectedCount: 1 });

    await user.click(screen.getByRole("button", { name: "Download selected items" }));
    expect(handlers.onDownload).toHaveBeenCalledOnce();
    expect(screen.queryByRole("button", { name: "Delete selected items" })).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "More selected item actions" }));
    await user.click(screen.getByRole("menuitem", { name: "Info" }));
    expect(handlers.onProperties).toHaveBeenCalledOnce();
    expect(screen.queryByRole("menuitem", { name: "Rename" })).not.toBeInTheDocument();
  });

  it("does not expose download or mutation actions to view-only bin guests", () => {
    renderActions({ mode: "share-readonly", isRecycleBin: true });

    expect(screen.queryByRole("button", { name: "Download selected items" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Delete selected items" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "More selected item actions" })).toBeVisible();
  });
});
