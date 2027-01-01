import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import ShareDeleteDialog from "./ShareDeleteDialog";

describe("ShareDeleteDialog wording", () => {
  it("uses soft-delete wording for a non-permanent delete even at a protected-looking path", () => {
    render(
      <ShareDeleteDialog
        isOpen
        onOpenChange={vi.fn()}
        onConfirm={vi.fn()}
        itemsToDeleteSize={1}
        currentPath="/.cloud_delete"
        isPermanent={false}
        isLoading={false}
      />,
    );

    expect(screen.getByText(/Are you sure you want to delete 1 item/)).toBeVisible();
    expect(screen.queryByText(/permanently delete/)).not.toBeInTheDocument();
  });

  it("uses permanent wording only when the caller confirms a bin share", () => {
    render(
      <ShareDeleteDialog
        isOpen
        onOpenChange={vi.fn()}
        onConfirm={vi.fn()}
        itemsToDeleteSize={2}
        currentPath="/deleted"
        isPermanent
        isLoading={false}
      />,
    );

    expect(screen.getByText(/permanently delete 2 item/)).toBeVisible();
    expect(screen.getByText(/cannot be undone/)).toBeVisible();
  });
});

describe("ShareDeleteDialog mobile bottom sheet", () => {
  it("anchors to the bottom on mobile while keeping the desktop centering classes", () => {
    render(
      <ShareDeleteDialog
        isOpen
        onOpenChange={vi.fn()}
        onConfirm={vi.fn()}
        itemsToDeleteSize={1}
        currentPath="/"
        isLoading={false}
      />,
    );

    const content = screen.getByRole("dialog");
    expect(content).toHaveClass(
      "max-md:inset-x-0",
      "max-md:bottom-0",
      "max-md:top-auto",
      "max-md:translate-x-0",
      "max-md:translate-y-0",
      "max-md:max-w-none!",
      "max-md:rounded-b-none",
      "max-md:rounded-t-3xl",
      "max-md:pb-[calc(1.5rem+env(safe-area-inset-bottom))]",
      "top-[50%]",
      "left-[50%]",
      "translate-x-[-50%]",
      "translate-y-[-50%]",
      "sm:max-w-md",
    );
  });
});
