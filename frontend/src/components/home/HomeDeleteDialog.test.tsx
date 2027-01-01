import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import HomeDeleteDialog from "./HomeDeleteDialog";

describe("HomeDeleteDialog wording", () => {
  it("uses recycle bin wording for a normal folder path", () => {
    render(
      <HomeDeleteDialog
        isOpen
        onOpenChange={vi.fn()}
        onConfirm={vi.fn()}
        itemsToDeleteSize={3}
        currentPath="/Photos"
        isLoading={false}
      />,
    );

    expect(screen.getByText(/move 3 item\(s\) to the recycle bin/)).toBeVisible();
    expect(screen.queryByText(/permanently delete/)).not.toBeInTheDocument();
  });

  it("uses permanent wording inside the recycle bin", () => {
    render(
      <HomeDeleteDialog
        isOpen
        onOpenChange={vi.fn()}
        onConfirm={vi.fn()}
        itemsToDeleteSize={2}
        currentPath="/.cloud_delete"
        isLoading={false}
      />,
    );

    expect(screen.getByText(/permanently delete 2 item/)).toBeVisible();
    expect(screen.getByText(/cannot be undone/)).toBeVisible();
  });
});

describe("HomeDeleteDialog mobile bottom sheet", () => {
  it("anchors to the bottom on mobile while keeping the desktop centering classes", () => {
    render(
      <HomeDeleteDialog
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
