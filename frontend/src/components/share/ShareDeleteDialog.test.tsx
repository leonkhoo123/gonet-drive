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
