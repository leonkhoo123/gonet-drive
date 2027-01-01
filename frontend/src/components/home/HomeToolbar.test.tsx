import { render, screen } from "@testing-library/react";
import type { ComponentProps } from "react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PreferencesProvider } from "@/context/PreferencesContext";
import HomeToolbar from "./HomeToolbar";

function renderToolbar(overrides: Partial<ComponentProps<typeof HomeToolbar>> = {}) {
  const props: ComponentProps<typeof HomeToolbar> = {
    currentPath: "/Folder",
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
    selectedFolderPath: null,
    isPinned: false,
    onPinFolder: vi.fn(),
    onUnpinFolder: vi.fn(),
    onSearchOpen: vi.fn(),
    onProperties: vi.fn(),
    onShare: vi.fn(),
    ...overrides,
  };
  return {
    ...render(
      <PreferencesProvider>
        <HomeToolbar {...props} />
      </PreferencesProvider>,
    ),
    props,
  };
}

beforeEach(() => {
  localStorage.clear();
});

describe("HomeToolbar overflow menu", () => {
  it("shows Folder info and Share this folder with no selection in a nested folder", async () => {
    const user = userEvent.setup();
    const { props } = renderToolbar();
    await user.click(screen.getByRole("button", { name: "More actions" }));

    await user.click(await screen.findByRole("menuitem", { name: "Folder info" }));
    expect(props.onProperties).toHaveBeenCalledWith(undefined, true);

    await user.click(screen.getByRole("button", { name: "More actions" }));
    await user.click(await screen.findByRole("menuitem", { name: "Share this folder" }));
    expect(props.onShare).toHaveBeenCalledWith(undefined, true, false);
    expect(screen.queryByRole("menuitem", { name: "Open" })).not.toBeInTheDocument();
  });

  it("hides Share this folder at the root and in the recycle bin", async () => {
    const user = userEvent.setup();
    const view = renderToolbar({ currentPath: "/" });
    await user.click(screen.getByRole("button", { name: "More actions" }));
    expect(await screen.findByRole("menuitem", { name: "Folder info" })).toBeVisible();
    expect(screen.queryByRole("menuitem", { name: "Share this folder" })).not.toBeInTheDocument();
    view.unmount();

    renderToolbar({ currentPath: "/.cloud_delete" });
    await user.click(screen.getByRole("button", { name: "More actions" }));
    expect(await screen.findByRole("menuitem", { name: "Folder info" })).toBeVisible();
    expect(screen.queryByRole("menuitem", { name: "Share this folder" })).not.toBeInTheDocument();
  });

  it("shows selection Info and single-item Share", async () => {
    const user = userEvent.setup();
    const { props } = renderToolbar({
      selectedItemsSize: 1,
      selectedItemName: "Report.pdf",
      selectedItemType: "file",
    });
    await user.click(screen.getByRole("button", { name: "More actions" }));

    await user.click(await screen.findByRole("menuitem", { name: "Info" }));
    expect(props.onProperties).toHaveBeenCalledWith("Report.pdf");

    await user.click(screen.getByRole("button", { name: "More actions" }));
    await user.click(await screen.findByRole("menuitem", { name: "Share" }));
    expect(props.onShare).toHaveBeenCalledWith("Report.pdf", false, true);
    expect(screen.queryByRole("menuitem", { name: "Open" })).not.toBeInTheDocument();
  });

  it("shows multi-selection Info without Share", async () => {
    const user = userEvent.setup();
    const { props } = renderToolbar({ selectedItemsSize: 2, selectedItemName: null });
    await user.click(screen.getByRole("button", { name: "More actions" }));

    await user.click(await screen.findByRole("menuitem", { name: "Info" }));
    expect(props.onProperties).toHaveBeenCalledWith(undefined);
    expect(screen.queryByRole("menuitem", { name: "Share" })).not.toBeInTheDocument();
  });

  it("passes an undefined file hint when the selected item type is unresolved", async () => {
    const user = userEvent.setup();
    const { props } = renderToolbar({
      selectedItemsSize: 1,
      selectedItemName: "Missing.txt",
    });
    await user.click(screen.getByRole("button", { name: "More actions" }));
    await user.click(await screen.findByRole("menuitem", { name: "Share" }));

    expect(props.onShare).toHaveBeenCalledWith("Missing.txt", false, undefined);
  });

  it("shows Rename and Delete inside the More actions menu", async () => {
    const user = userEvent.setup();
    const { props } = renderToolbar({
      selectedItemsSize: 1,
      selectedItemName: "Report.pdf",
      selectedItemType: "file",
    });
    expect(screen.queryByTitle("Rename")).not.toBeInTheDocument();
    expect(screen.queryByTitle("Delete")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "More actions" }));
    await user.click(await screen.findByRole("menuitem", { name: "Rename" }));
    expect(props.onRename).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole("button", { name: "More actions" }));
    await user.click(await screen.findByRole("menuitem", { name: "Delete" }));
    expect(props.onDelete).toHaveBeenCalledTimes(1);
  });

  it("disables Rename and Delete in the More actions menu when unavailable", async () => {
    const user = userEvent.setup();
    renderToolbar({ currentPath: "/.cloud_delete" });
    await user.click(screen.getByRole("button", { name: "More actions" }));
    expect(await screen.findByRole("menuitem", { name: "Rename" })).toHaveAttribute("aria-disabled", "true");
    expect(screen.getByRole("menuitem", { name: "Delete" })).toHaveAttribute("aria-disabled", "true");
  });

  it("hides selection Share for recycle bin selections and .cloud_delete", async () => {
    const user = userEvent.setup();
    const view = renderToolbar({
      selectedItemsSize: 1,
      selectedItemName: "Visible.txt",
      isRecycleBinSelected: true,
    });
    await user.click(screen.getByRole("button", { name: "More actions" }));
    expect(await screen.findByRole("menuitem", { name: "Info" })).toBeVisible();
    expect(screen.queryByRole("menuitem", { name: "Share" })).not.toBeInTheDocument();
    view.unmount();

    renderToolbar({
      selectedItemsSize: 1,
      selectedItemName: ".cloud_delete",
      selectedItemType: "dir",
    });
    await user.click(screen.getByRole("button", { name: "More actions" }));
    expect(await screen.findByRole("menuitem", { name: "Info" })).toBeVisible();
    expect(screen.queryByRole("menuitem", { name: "Share" })).not.toBeInTheDocument();
  });
});

describe("HomeToolbar pin button", () => {
  it("renders the pin button before the More actions button when a folder is selected", () => {
    renderToolbar({ selectedFolderPath: "/Folder", isPinned: false });
    const pinButton = screen.getByTitle("Pin to sidebar");
    const moreButton = screen.getByRole("button", { name: "More actions" });
    expect(
      pinButton.compareDocumentPosition(moreButton) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("renders the unpin button before More actions when the folder is pinned", () => {
    renderToolbar({ selectedFolderPath: "/Folder", isPinned: true });
    const pinButton = screen.getByTitle("Unpin from sidebar");
    const moreButton = screen.getByRole("button", { name: "More actions" });
    expect(
      pinButton.compareDocumentPosition(moreButton) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("does not render a pin button when no folder is selected", () => {
    renderToolbar({ selectedFolderPath: null });
    expect(screen.queryByTitle("Pin to sidebar")).not.toBeInTheDocument();
    expect(screen.queryByTitle("Unpin from sidebar")).not.toBeInTheDocument();
  });
});
