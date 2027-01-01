import { render, screen } from "@testing-library/react";
import type { ComponentProps } from "react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import ShareToolbar from "./ShareToolbar";

function renderToolbar(overrides: Partial<ComponentProps<typeof ShareToolbar>> = {}) {
  const props: ComponentProps<typeof ShareToolbar> = {
    currentPath: "/",
    selectedItemsSize: 0,
    clipboardItemsCount: 0,
    clipboardOperation: null,
    onBack: vi.fn(),
    onSelectAll: vi.fn(),
    onCut: vi.fn(),
    onCopy: vi.fn(),
    onPaste: vi.fn(),
    onRename: vi.fn(),
    onDelete: vi.fn(),
    onDownload: vi.fn(),
    onRefresh: vi.fn(),
    onCreateFolder: vi.fn(),
    authority: "modify",
    onSearchOpen: vi.fn(),
    onProperties: vi.fn(),
    ...overrides,
  };
  return { ...render(<ShareToolbar {...props} />), props };
}

describe("ShareToolbar overflow menu", () => {
  it("shows Folder info with no selection and invokes current-dir properties", async () => {
    const user = userEvent.setup();
    const { props } = renderToolbar();
    await user.click(screen.getByRole("button", { name: "More actions" }));
    await user.click(await screen.findByRole("menuitem", { name: "Folder info" }));

    expect(props.onProperties).toHaveBeenCalledWith(undefined, true);
    expect(screen.queryByRole("menuitem", { name: "Share" })).not.toBeInTheDocument();
  });

  it("disables Folder info for single-file shares and hides the More actions trigger when access denied", async () => {
    const user = userEvent.setup();
    const view = renderToolbar({ isSingleFile: true, currentPath: "/Report.pdf" });
    await user.click(screen.getByRole("button", { name: "More actions" }));
    expect(await screen.findByRole("menuitem", { name: "Folder info" })).toHaveAttribute("aria-disabled", "true");
    await user.keyboard("{Escape}");
    view.unmount();

    renderToolbar({ isAccessDenied: true });
    expect(screen.queryByRole("button", { name: "More actions" })).not.toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: "Folder info" })).not.toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: "Info" })).not.toBeInTheDocument();
  });

  it("shows Rename and Delete inside the More actions menu for modify authority", async () => {
    const user = userEvent.setup();
    const { props } = renderToolbar({ selectedItemsSize: 1, selectedItemName: "Visible.txt" });
    expect(screen.queryByTitle("Rename")).not.toBeInTheDocument();
    expect(screen.queryByTitle("Delete")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "More actions" }));
    await user.click(await screen.findByRole("menuitem", { name: "Rename" }));
    expect(props.onRename).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole("button", { name: "More actions" }));
    await user.click(await screen.findByRole("menuitem", { name: "Delete" }));
    expect(props.onDelete).toHaveBeenCalledTimes(1);
  });

  it("omits Rename and Delete from the More actions menu for view authority", async () => {
    const user = userEvent.setup();
    renderToolbar({ authority: "view", selectedItemsSize: 1, selectedItemName: "Visible.txt" });
    await user.click(screen.getByRole("button", { name: "More actions" }));
    expect(await screen.findByRole("menuitem", { name: "Info" })).toBeVisible();
    expect(screen.queryByRole("menuitem", { name: "Rename" })).not.toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: "Delete" })).not.toBeInTheDocument();
  });

  it("shows selection Info and never a Share action", async () => {
    const user = userEvent.setup();
    const { props } = renderToolbar({ selectedItemsSize: 1, selectedItemName: "Visible.txt" });
    await user.click(screen.getByRole("button", { name: "More actions" }));
    await user.click(await screen.findByRole("menuitem", { name: "Info" }));

    expect(props.onProperties).toHaveBeenCalledWith("Visible.txt");
    expect(screen.queryByRole("menuitem", { name: "Share" })).not.toBeInTheDocument();
  });
});
