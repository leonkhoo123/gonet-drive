import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { MobileClipboardToast } from "./MobileClipboardToast";

describe("MobileClipboardToast", () => {
  it("disables and guards Paste inside the actual recycle bin while retaining clear", async () => {
    const user = userEvent.setup();
    const onPaste = vi.fn();
    const onClearClipboard = vi.fn();
    render(
      <MobileClipboardToast
        clipboardItemsCount={2}
        operation="copy"
        sourceDir="/"
        currentPath="/.cloud_delete"
        isRecycleBin
        onPaste={onPaste}
        onClearClipboard={onClearClipboard}
      />,
    );

    const paste = screen.getByRole("button", { name: "Paste" });
    expect(paste).toBeDisabled();
    await user.click(paste);
    expect(onPaste).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Clear clipboard" }));
    expect(onClearClipboard).toHaveBeenCalledOnce();
  });

  it("keeps Paste available outside the bin", async () => {
    const user = userEvent.setup();
    const onPaste = vi.fn();
    render(
      <MobileClipboardToast
        clipboardItemsCount={1}
        operation="copy"
        sourceDir="/"
        currentPath="/Documents"
        onPaste={onPaste}
        onClearClipboard={vi.fn()}
      />,
    );

    await user.click(screen.getByRole("button", { name: "Paste" }));
    expect(onPaste).toHaveBeenCalledOnce();
  });
});
