import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { MouseEvent as ReactMouseEvent } from "react";
import type { FileInterface } from "@/api/api-file";
import { formatBytes, formatLastModified } from "@/utils/utils";
import {
  MobileFileListItem,
  type MobileFileListItemProps,
} from "./MobileFileListItem";

const file: FileInterface = {
  name: "Quarterly report.pdf",
  type: "file",
  modified: "2025-08-14T12:30:00.000Z",
  size: 1024,
  url: "",
  media_type: "pdf",
  path: "/Quarterly report.pdf",
};

function renderItem(
  item: FileInterface = file,
  overrides: Partial<Omit<MobileFileListItemProps, "file">> = {},
) {
  const props: MobileFileListItemProps = {
    file: item,
    index: 2,
    isSelected: false,
    isSelectionMode: false,
    isHidden: false,
    isCut: false,
    isRecycleBin: false,
    viewMode: "list",
    onActivate: vi.fn(),
    onDoubleClick: vi.fn(),
    onTouchStart: vi.fn(),
    onTouchEnd: vi.fn(),
    onTouchMove: vi.fn(),
    onSelect: vi.fn(),
    ...overrides,
  };

  const outsideEvents = {
    click: vi.fn(),
    contextMenu: vi.fn(),
    touchStart: vi.fn(),
    touchEnd: vi.fn(),
    touchMove: vi.fn(),
  };

  return {
    ...render(
      <div
        onClick={outsideEvents.click}
        onContextMenu={outsideEvents.contextMenu}
        onTouchStart={outsideEvents.touchStart}
        onTouchEnd={outsideEvents.touchEnd}
        onTouchMove={outsideEvents.touchMove}
        onTouchCancel={outsideEvents.touchEnd}
      >
        <MobileFileListItem {...props} />
      </div>,
    ),
    props,
    outsideEvents,
  };
}

function getFileRow(): HTMLElement {
  const row = document.getElementById("file-item-2");
  if (!row) throw new Error("Expected file-item-2 to be rendered");
  return row;
}

function getPreviewWrapper(row: HTMLElement): HTMLElement {
  const wrapper = row.querySelector<HTMLElement>("[data-file-preview-wrapper]");
  if (!wrapper) throw new Error("Expected grid preview wrapper to be rendered");
  return wrapper;
}

describe("MobileFileListItem", () => {
  it("renders a filename-first list row with separate modified and size metadata", () => {
    renderItem();

    const filename = screen.getByText(file.name);
    const modified = screen.getByText(formatLastModified(file.modified));
    const size = screen.getByText(formatBytes(file.size));

    expect(filename).toBeVisible();
    expect(modified).toBeVisible();
    expect(size).toBeVisible();
    expect(filename.compareDocumentPosition(modified) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(modified.compareDocumentPosition(size) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(modified.parentElement).toHaveClass("justify-between", "min-w-0", "items-center", "text-sm", "leading-5");
    expect(filename).toHaveClass("text-base", "leading-6");
    expect(screen.queryByRole("button", { name: `Select ${file.name}` })).not.toBeInTheDocument();
    expect(getFileRow()).toHaveClass("pl-3");
    expect(getFileRow()).not.toHaveClass("pl-12", "rounded-xl");
    expect(getFileRow()).toHaveClass(
      "after:absolute",
      "after:bottom-0",
      "after:left-[4.5rem]",
      "after:right-4",
      "after:bg-border/50",
    );
    expect(modified.parentElement?.parentElement).not.toHaveClass("border-b");
  });

  it.each<{ viewMode: "list" | "grid"; isSelectionMode: boolean }>([
    { viewMode: "list", isSelectionMode: false },
    { viewMode: "list", isSelectionMode: true },
    { viewMode: "grid", isSelectionMode: false },
    { viewMode: "grid", isSelectionMode: true },
  ])("has only activation/selection controls, with no per-file menu ($viewMode, selection=$isSelectionMode)", (options) => {
    renderItem(file, options);

    expect(document.querySelectorAll("button")).toHaveLength(options.isSelectionMode ? 1 : 0);
    expect(screen.queryByRole("button", { name: /more|menu|options/i })).not.toBeInTheDocument();
    if (options.isSelectionMode) {
      expect(screen.getByRole("button", { name: `Select ${file.name}` })).toBeVisible();
      if (options.viewMode === "list") expect(getFileRow()).toHaveClass("pl-12", "pr-4", "after:left-[6.75rem]");
    } else {
      expect(screen.queryByRole("button", { name: `Select ${file.name}` })).not.toBeInTheDocument();
      if (options.viewMode === "list") expect(getFileRow()).toHaveClass("pl-3");
    }
    expect(screen.getByRole("button", {
      name: options.isSelectionMode ? `Activate file ${file.name}` : `Open file ${file.name}`,
    })).toBeVisible();
  });

  it("forwards activation and touch handlers on the correctly indexed main element", async () => {
    const user = userEvent.setup();
    const { props, outsideEvents } = renderItem();
    const targetIds: string[] = [];
    vi.mocked(props.onActivate).mockImplementation((event) => {
      targetIds.push(event.currentTarget.id);
    });
    const main = screen.getByText(file.name);

    await user.click(main);
    expect(props.onActivate).toHaveBeenCalledTimes(1);
    expect(targetIds).toEqual(["file-item-2"]);

    const row = getFileRow();
    fireEvent.touchStart(row);
    fireEvent.touchMove(row);
    fireEvent.touchEnd(row);
    fireEvent.touchCancel(row);

    expect(props.onTouchStart).toHaveBeenCalledTimes(1);
    expect(props.onTouchMove).toHaveBeenCalledTimes(1);
    expect(props.onTouchEnd).toHaveBeenCalledTimes(2);
    expect(outsideEvents.click).toHaveBeenCalledTimes(1);
    expect(outsideEvents.touchStart).toHaveBeenCalledTimes(1);
    expect(outsideEvents.touchMove).toHaveBeenCalledTimes(1);
    expect(outsideEvents.touchEnd).toHaveBeenCalledTimes(2);
  });

  it("forwards double-click activation on the main row", () => {
    const { props } = renderItem();
    fireEvent.doubleClick(getFileRow());
    expect(props.onDoubleClick).toHaveBeenCalledTimes(1);
  });

  it("supports keyboard activation without hijacking selection-button keys", async () => {
    const user = userEvent.setup();
    const { props } = renderItem(file, { isSelectionMode: true });
    const row = getFileRow();

    row.focus();
    await user.keyboard("{Enter}");
    expect(props.onActivate).toHaveBeenCalledTimes(1);

    await user.keyboard(" ");
    expect(props.onActivate).toHaveBeenCalledTimes(2);

    screen.getByRole("button", { name: `Select ${file.name}` }).focus();
    await user.keyboard(" ");
    expect(props.onSelect).toHaveBeenCalledTimes(1);
    expect(props.onActivate).toHaveBeenCalledTimes(2);
  });

  it("exposes selected state without highlighting the row", () => {
    renderItem(file, { isSelected: true, isSelectionMode: true });

    const selection = screen.getByRole("button", { name: `Deselect ${file.name}` });
    expect(selection).toHaveAttribute("aria-pressed", "true");
    expect(selection.querySelector("svg")).toBeInTheDocument();
    expect(selection.firstElementChild).toHaveClass("border-primary", "bg-primary");
    const row = getFileRow();
    expect(row).not.toHaveClass("border-primary/30", "bg-primary/10");
    expect(row).toHaveClass("border-transparent", "bg-transparent", "after:bg-transparent");
    expect(screen.getByText(file.name)).toHaveClass("text-foreground");
  });

  it("stops selection click/touch propagation without activating the file or its long press", async () => {
    const user = userEvent.setup();
    const { props, outsideEvents } = renderItem(file, { isSelectionMode: true });
    const selection = screen.getByRole("button", { name: `Select ${file.name}` });

    fireEvent.touchStart(selection);
    fireEvent.touchMove(selection);
    fireEvent.touchEnd(selection);
    fireEvent.touchCancel(selection);

    expect(props.onTouchStart).not.toHaveBeenCalled();
    expect(props.onTouchEnd).not.toHaveBeenCalled();
    expect(props.onTouchMove).not.toHaveBeenCalled();
    expect(props.onSelect).not.toHaveBeenCalled();
    expect(outsideEvents.touchStart).not.toHaveBeenCalled();
    expect(outsideEvents.touchEnd).not.toHaveBeenCalled();
    expect(outsideEvents.touchMove).not.toHaveBeenCalled();

    await user.click(selection);
    expect(props.onSelect).toHaveBeenCalledTimes(1);
    expect(props.onActivate).not.toHaveBeenCalled();
    expect(outsideEvents.click).not.toHaveBeenCalled();
    expect(selection).toHaveAttribute("aria-pressed", "false");
    expect(selection).toHaveClass("size-12");
    const circle = selection.firstElementChild;
    expect(circle).toHaveClass(
      "border-[1.5px]",
      "border-muted-foreground/50",
      "bg-background",
      "ring-2",
      "ring-background",
      "shadow-sm",
    );
    expect(circle).not.toHaveClass("border-primary", "border-2");
  });

  it("stops pointerdown propagation from the selection indicator so parent long press does not fire", () => {
    const onPointerDown = vi.fn();
    const { props } = renderItem(file, { isSelectionMode: true, onPointerDown });
    const selection = screen.getByRole("button", { name: `Select ${file.name}` });

    fireEvent.pointerDown(selection);

    expect(onPointerDown).not.toHaveBeenCalled();
    expect(props.onActivate).not.toHaveBeenCalled();

    fireEvent.pointerDown(getFileRow());
    expect(onPointerDown).toHaveBeenCalledTimes(1);
  });

  it("forwards context menu events to onContextMenu and keeps selection indicator suppression", () => {
    const onContextMenu = vi.fn((event: ReactMouseEvent<HTMLElement>) => { event.preventDefault(); });
    const { props, outsideEvents } = renderItem(file, { isSelectionMode: true, onContextMenu });
    const rowEvent = new MouseEvent("contextmenu", { bubbles: true, cancelable: true });
    const controlEvent = new MouseEvent("contextmenu", { bubbles: true, cancelable: true });

    getFileRow().dispatchEvent(rowEvent);
    screen.getByRole("button", { name: `Select ${file.name}` }).dispatchEvent(controlEvent);

    expect(onContextMenu).toHaveBeenCalledTimes(1);
    expect(rowEvent.defaultPrevented).toBe(true);
    expect(controlEvent.defaultPrevented).toBe(true);
    expect(outsideEvents.contextMenu).toHaveBeenCalledTimes(1);
    expect(props.onActivate).not.toHaveBeenCalled();
    expect(props.onSelect).not.toHaveBeenCalled();
  });

  it("does not swallow context menu events when no handler is supplied", () => {
    const { outsideEvents } = renderItem(file);
    const event = new MouseEvent("contextmenu", { bubbles: true, cancelable: true });

    getFileRow().dispatchEvent(event);

    expect(event.defaultPrevented).toBe(false);
    expect(outsideEvents.contextMenu).toHaveBeenCalledTimes(1);
  });

  it.each<"list" | "grid">(["list", "grid"])(
    "forwards context menu events on %s media rows",
    (viewMode) => {
      const mediaFile = { ...file, media_type: "photo", url: "/photo/play/file/photo.jpg" };
      const onContextMenu = vi.fn();
      renderItem(mediaFile, { viewMode, onContextMenu });
      const event = new MouseEvent("contextmenu", { bubbles: true, cancelable: true });

      getFileRow().dispatchEvent(event);

      expect(onContextMenu).toHaveBeenCalledTimes(1);
      expect(event.defaultPrevented).toBe(false);
    },
  );

  it.each<[number, string]>([
    [0, "0 items"],
    [1, "1 item"],
    [24, "24 items"],
  ])("shows exact singular/plural folder count: %s", (count, label) => {
    const folder: FileInterface & { item_count: number } = {
      ...file,
      name: "Documents",
      type: "dir",
      item_count: count,
    };
    renderItem(folder);

    expect(screen.getByText(label)).toBeVisible();
    expect(screen.queryByRole("button", { name: "Select Documents" })).not.toBeInTheDocument();
  });

  it("shows an accessible Unavailable label for a missing folder count, not a fake zero", () => {
    renderItem({ ...file, type: "dir", name: "Documents" });

    const unavailable = screen.getByText("Unavailable");
    expect(unavailable).toBeVisible();
    expect(unavailable).toHaveAttribute("title", "Folder item count is unavailable");
    expect(unavailable).toHaveAccessibleName("Folder item count is unavailable");
    expect(screen.queryByText("0 items")).not.toBeInTheDocument();
  });

  it("treats a null or invalid API count as unavailable", () => {
    const folder: FileInterface & { item_count: number | null } = {
      ...file,
      type: "dir",
      name: "Documents",
      item_count: null,
    };
    const view = renderItem(folder);
    expect(screen.getByText("Unavailable")).toHaveAttribute("title", "Folder item count is unavailable");

    view.rerender(<MobileFileListItem {...view.props} file={{ ...folder, item_count: Number.NaN }} />);
    expect(screen.getByText("Unavailable")).toHaveAttribute("title", "Folder item count is unavailable");
  });

  it("places a grid selection circle inside the top-left thumbnail area while keeping the shared indicator top-right", () => {
    renderItem({ ...file, isShared: true, type: "dir", item_count: 24 }, {
      viewMode: "grid",
      isSelected: true,
      isSelectionMode: true,
    });

    const selection = screen.getByRole("button", { name: `Deselect ${file.name}` });
    expect(selection).toHaveClass(
      "absolute",
      "left-2",
      "top-3",
      "items-start",
      "justify-start",
      "size-12",
    );
    expect(selection).not.toHaveClass("-left-3", "-top-3", "justify-end", "right-7", "top-7", "right-4", "top-4");
    const tick = selection.firstElementChild;
    expect(tick).toHaveClass("size-6", "border-primary", "bg-primary");
    // 48px tappable hit area around the 24px tick.
    expect(selection).toHaveClass("size-12");
    expect(tick).toHaveClass("size-6");
    const shared = screen.getByRole("img", { name: "Shared" });
    expect(shared.parentElement).toHaveClass("absolute", "right-2", "top-3", "z-10");
    expect(shared.parentElement).not.toHaveClass("left-2");
    // Tick (top-left) and shared badge (top-right) stay on opposite sides.
    expect(selection).toHaveClass("left-2");
    expect(selection).not.toHaveClass("right-2", "right-7");

    const row = document.getElementById("file-item-2");
    expect(row).toHaveClass("flex-col", "bg-transparent", "p-3", "overflow-hidden");
    expect(row).not.toHaveClass("border-primary/30", "bg-primary/10");
    // Tick is a sibling overlaid on the card, not clipped by the card overflow.
    expect(selection.parentElement).toBe(row?.parentElement);
    expect(selection.parentElement).not.toHaveClass("overflow-hidden");
    const previewWrapper = getPreviewWrapper(getFileRow());
    expect(previewWrapper.parentElement).toBe(row);

    const modified = screen.getByText(formatLastModified(file.modified));
    const count = screen.getByText("24 items");
    expect(modified.parentElement).toBe(count.parentElement);
    expect(modified.parentElement).toHaveClass("flex", "justify-between", "min-w-0");
  });

  it("keeps the shared indicator top-right in normal grid mode", () => {
    renderItem({ ...file, isShared: true, type: "dir", item_count: 24 }, {
      viewMode: "grid",
      isSelectionMode: false,
    });

    const shared = screen.getByRole("img", { name: "Shared" });
    expect(shared.parentElement).toHaveClass("absolute", "right-2", "top-3");
    expect(shared.parentElement).not.toHaveClass("left-2");
  });

  it("keeps normal grid items free of selection controls and reserved checkbox spacing", () => {
    renderItem({ ...file, media_type: "photo", url: "/photo/play/file/x.jpg" }, { viewMode: "grid", isSelectionMode: false });

    expect(screen.queryByRole("button", { name: `Select ${file.name}` })).not.toBeInTheDocument();
    expect(getPreviewWrapper(getFileRow())).not.toHaveClass("mt-9");
  });

  it("keeps grid card layout and height classes stable across selection and selected/unselected toggles", () => {
    const mediaFile: FileInterface = {
      ...file,
      media_type: "photo",
      url: "/photo/play/file/x.jpg",
    };
    const view = renderItem(mediaFile, { viewMode: "grid", isSelectionMode: false });
    const baseProps = view.props;

    const normalRow = getFileRow();
    const normalPreviewWrapper = getPreviewWrapper(normalRow);
    const normalPreview = normalPreviewWrapper.querySelector<HTMLElement>("img")?.parentElement;
    expect(normalPreview).not.toBeNull();
    const normalRowClass = normalRow.className;
    const normalPreviewClass = normalPreview?.className;
    const normalPreviewWrapperClass = normalPreviewWrapper.className;

    const expectStableLayout = () => {
      const row = getFileRow();
      expect(row.className).toBe(normalRowClass);
      expect(row).not.toHaveClass("mt-9");
      const previewWrapper = getPreviewWrapper(row);
      expect(previewWrapper.className).toBe(normalPreviewWrapperClass);
      expect(previewWrapper).not.toHaveClass("mt-9");
      expect(previewWrapper.querySelector<HTMLElement>("img")?.parentElement?.className).toBe(normalPreviewClass);
    };

    expect(screen.queryByRole("button", { name: `Select ${mediaFile.name}` })).not.toBeInTheDocument();
    expectStableLayout();

    view.rerender(<MobileFileListItem {...baseProps} isSelectionMode isSelected={false} />);
    const unselectedButton = screen.getByRole("button", { name: `Select ${mediaFile.name}` });
    expect(unselectedButton).toBeVisible();
    expect(unselectedButton).toHaveClass("absolute", "left-2", "top-3", "items-start", "justify-start", "size-12");
    expect(unselectedButton).not.toHaveClass("-left-3", "-top-3", "justify-end", "right-7", "top-7", "right-4", "top-4");
    expect(unselectedButton).toHaveAttribute("aria-pressed", "false");
    expect(unselectedButton.firstElementChild).toHaveClass(
      "border-muted-foreground/50",
      "bg-background",
      "ring-2",
      "ring-background",
      "shadow-sm",
    );
    expectStableLayout();

    view.rerender(<MobileFileListItem {...baseProps} isSelectionMode isSelected />);
    const selectedButton = screen.getByRole("button", { name: `Deselect ${mediaFile.name}` });
    expect(selectedButton).toBeVisible();
    expect(selectedButton).toHaveAttribute("aria-pressed", "true");
    expect(selectedButton.firstElementChild).toHaveClass("border-primary", "bg-primary");
    expect(selectedButton.querySelector("svg")).toBeInTheDocument();
    expectStableLayout();

    view.rerender(<MobileFileListItem {...baseProps} isSelectionMode isSelected={false} />);
    const reselectedButton = screen.getByRole("button", { name: `Select ${mediaFile.name}` });
    expect(reselectedButton).toBeVisible();
    expect(reselectedButton).toHaveAttribute("aria-pressed", "false");
    expect(reselectedButton.firstElementChild).toHaveClass("border-muted-foreground/50", "bg-background");
    expectStableLayout();

    view.rerender(<MobileFileListItem {...baseProps} />);
    expect(screen.queryByRole("button", { name: `Select ${mediaFile.name}` })).not.toBeInTheDocument();
    expectStableLayout();
  });

  it.each<"list" | "grid">(["list", "grid"])("preserves shared, corrupt-video and pinned indicators in %s", (viewMode) => {
    renderItem({
      ...file,
      media_type: "video",
      isShared: true,
      integrity_status: "corrupt",
      url: "",
    }, { viewMode, isPinned: true });

    expect(screen.getByRole("img", { name: "Shared" }).querySelector("svg")).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "Corrupt video" }).querySelector("svg")).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "Pinned folder" }).querySelector("svg")).toBeInTheDocument();
  });

  it("preserves media aspect ratio in grid previews with object-contain", () => {
    const mediaFile: FileInterface = {
      ...file,
      name: "Movie.mp4",
      media_type: "video",
      url: "/user/video/play/Movie.mp4",
    };
    renderItem(mediaFile, { viewMode: "grid" });

    const thumbnail = screen.getByRole("img", { name: mediaFile.name });
    expect(thumbnail).toHaveClass("object-contain");
    expect(thumbnail).not.toHaveClass("object-cover");
  });

  it.each([
    { label: "folder", item: { ...file, name: "Documents", type: "dir" as const, item_count: 2 }, name: "Documents" },
    { label: "recycle bin", item: { ...file, name: ".cloud_delete", type: "dir" as const, item_count: 0 }, name: "Recycle Bin" },
  ])("uses a larger $label icon in grid view", ({ item, name }) => {
    renderItem(item, { viewMode: "grid" });

    expect(screen.getByText(name)).toBeVisible();
    expect(document.querySelector("svg")).toHaveClass("size-20");
  });

  it("falls back to a larger icon when a photo thumbnail cannot load", () => {
    const photo: FileInterface = {
      ...file,
      name: "Landscape.jpg",
      media_type: "photo",
      url: "/user/photo/play/Landscape.jpg",
    };
    renderItem(photo);

    const thumbnail = screen.getByRole("img", { name: "Landscape.jpg" });
    expect(thumbnail).toHaveAttribute("src", "/user/photo/thumbnail/Landscape.jpg");
    fireEvent.error(thumbnail);
    expect(screen.queryByRole("img", { name: "Landscape.jpg" })).not.toBeInTheDocument();
    expect(document.querySelector("svg")).toBeInTheDocument();
  });

  it("tightens the top spacing on the first list row", () => {
    renderItem(file, { index: 0 });

    expect(document.getElementById("file-item-0")).toHaveClass("min-h-[62px]", "pt-0");
  });

  it("restores normal top spacing on the first list row while search is open", () => {
    renderItem(file, { index: 0, isSearchOpen: true });

    const row = document.getElementById("file-item-0");
    expect(row).toHaveClass("min-h-[68px]", "py-2");
    expect(row).not.toHaveClass("min-h-[62px]", "pt-0");
  });

  it("keeps the tightened first row while compact search is open", () => {
    renderItem(file, { index: 0, isSearchOpen: true, isCompact: true });

    const row = document.getElementById("file-item-0");
    expect(row).toHaveClass("min-h-[62px]", "pt-0");
    expect(row).not.toHaveClass("min-h-[68px]", "py-2");
  });

  it("constrains long filenames and metadata so a 320px row can truncate", () => {
    const longName = "A very long filename with an intentionally-unbroken-name-and-extension.pdf";
    renderItem({ ...file, name: longName });

    expect(document.getElementById("file-item-2")).toHaveClass("w-full", "min-w-0", "max-w-full");
    expect(screen.getByText(longName)).toHaveClass("truncate", "min-w-0", "flex-1");
    expect(screen.getByText(formatLastModified(file.modified))).toHaveClass("truncate", "min-w-0", "flex-1");
    expect(screen.getByText(formatBytes(file.size))).toHaveClass("shrink-0", "whitespace-nowrap");
  });

  it("disables protected .cloud_delete rows outside confirmed bin surfaces", () => {
    const binNamedFolder = { ...file, type: "dir" as const, name: ".cloud_delete", item_count: 0 };
    const { props } = renderItem(binNamedFolder, {
      allowRecycleBinAlias: false,
      isProtected: true,
      isRecycleBin: false,
      isSelectionMode: true,
    });

    expect(screen.getByText(".cloud_delete")).toBeVisible();
    expect(screen.queryByText("Recycle Bin")).not.toBeInTheDocument();
    const protectedRow = screen.getByRole("button", { name: "Protected item .cloud_delete, unavailable" });
    expect(protectedRow).toHaveAttribute("aria-disabled", "true");
    expect(protectedRow).toHaveAttribute("tabindex", "-1");
    expect(screen.queryByRole("button", { name: "Select .cloud_delete" })).not.toBeInTheDocument();

    fireEvent.click(protectedRow);
    expect(props.onActivate).not.toHaveBeenCalled();
  });

  it("keeps the recycle-bin alias for an API-confirmed bin surface", () => {
    renderItem({ ...file, type: "dir", name: ".cloud_delete", item_count: 0 }, {
      allowRecycleBinAlias: true,
      isRecycleBin: true,
    });

    expect(screen.getByText("Recycle Bin")).toBeVisible();
    expect(screen.getByRole("button", { name: "Open folder Recycle Bin, in Recycle Bin" })).toBeVisible();
  });

  it("labels the recycle bin and preserves hidden/cut visual state", () => {
    renderItem({ ...file, type: "dir", name: ".cloud_delete" }, {
      isHidden: true,
      isCut: true,
      isRecycleBin: true,
    });

    expect(screen.getByText("Recycle Bin")).toBeVisible();
    expect(screen.queryByRole("button", { name: "Select Recycle Bin" })).not.toBeInTheDocument();
    expect(document.getElementById("file-item-2")).toHaveClass("opacity-50");
    expect(document.getElementById("file-item-2")).toHaveAccessibleName("Open folder Recycle Bin, hidden, cut, in Recycle Bin");
  });
});
