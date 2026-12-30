import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { FileInterface } from "@/api/api-file";
import { FileListItem } from "./FileListItem";

const file: FileInterface = {
  name: "Documents",
  type: "dir",
  size: 0,
  modified: "2026-12-29T10:00:00Z",
  url: "",
  path: "/Documents",
  item_count: 24,
};

function renderDesktop(viewMode: "list" | "grid") {
  const noop: () => void = vi.fn();
  render(
    <FileListItem
      file={file}
      index={0}
      isSelected={false}
      isSelectionMode={false}
      useMobileRows={false}
      onSelectItem={noop}
      isHidden={false}
      isCut={false}
      isRecycleBin={false}
      transitioningFolder={null}
      handleItemClick={vi.fn()}
      handleContextMenu={noop}
      handlePointerDown={noop}
      handleItemDoubleClick={vi.fn()}
      handleTouchStart={noop}
      handleTouchEnd={noop}
      handleTouchMove={noop}
      onRename={noop}
      onDelete={noop}
      onDownload={noop}
      onProperties={noop}
      onCut={noop}
      onCopy={noop}
      onPaste={noop}
      onFileContextMenu={vi.fn()}
      clipboardItemsCount={0}
      clipboardOperation={null}
      currentPath="/"
      selectedItemsSize={0}
      hasSelectedDelete={false}
      viewMode={viewMode}
    />,
  );
}

describe.each(["list", "grid"] as const)("desktop %s file rendering", (viewMode) => {
  it("does not introduce mobile selection circles or per-file mobile menus", () => {
    renderDesktop(viewMode);

    expect(screen.getByText("Documents")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Select Documents" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "More options" })).not.toBeInTheDocument();
    expect(screen.queryByText("24 items")).not.toBeInTheDocument();
  });
});
