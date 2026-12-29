import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { MobileFloatingActionButton } from "./MobileFloatingActionButton";

describe("MobileFloatingActionButton", () => {
  it("is labeled, focusable and operable from the keyboard", async () => {
    const user = userEvent.setup();
    render(
      <MobileFloatingActionButton
        isHidden={false}
        onCreateFolder={vi.fn()}
        onUploadFiles={vi.fn()}
      />,
    );

    const button = screen.getByRole("button", { name: "Create or upload files" });
    button.focus();
    expect(button).toHaveFocus();

    await user.keyboard("{Enter}");
    expect(screen.getByRole("menuitem", { name: "Create Folder" })).toBeVisible();
  });

  it("hides and guards upload actions inside the actual recycle bin", () => {
    const onCreateFolder = vi.fn();
    const onUploadFiles = vi.fn();
    render(
      <MobileFloatingActionButton
        isHidden={false}
        isRecycleBin
        onCreateFolder={onCreateFolder}
        onUploadFiles={onUploadFiles}
      />,
    );

    expect(screen.queryByRole("button", { name: "Create or upload files" })).not.toBeInTheDocument();
    expect(onCreateFolder).not.toHaveBeenCalled();
    expect(onUploadFiles).not.toHaveBeenCalled();
  });
});
