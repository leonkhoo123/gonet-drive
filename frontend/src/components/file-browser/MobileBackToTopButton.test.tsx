import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { MobileBackToTopButton } from "./MobileBackToTopButton";

describe("MobileBackToTopButton", () => {
  it("renders nothing while hidden", () => {
    render(<MobileBackToTopButton scrollElement={null} isVisible={false} />);

    expect(screen.queryByRole("button", { name: "Back to top" })).not.toBeInTheDocument();
  });

  it("smoothly scrolls the content scroller back to the top", async () => {
    const user = userEvent.setup();
    const scrollElement = document.createElement("div");
    const scrollTo = vi.fn();
    Object.assign(scrollElement, { scrollTo });
    const parentClick = vi.fn();

    render(
      <div onClick={parentClick}>
        <MobileBackToTopButton scrollElement={scrollElement} isVisible />
      </div>,
    );

    const button = screen.getByRole("button", { name: "Back to top" });
    expect(button).toBeVisible();

    await user.click(button);

    expect(scrollTo).toHaveBeenCalledWith({ top: 0, behavior: "smooth" });
    expect(parentClick).not.toHaveBeenCalled();
  });

  it("falls back to setting scrollTop when scrollTo is unavailable", async () => {
    const user = userEvent.setup();
    const scrollElement = document.createElement("div");
    Object.assign(scrollElement, { scrollTo: undefined });
    scrollElement.scrollTop = 120;

    render(<MobileBackToTopButton scrollElement={scrollElement} isVisible />);

    await user.click(screen.getByRole("button", { name: "Back to top" }));

    expect(scrollElement.scrollTop).toBe(0);
  });
});
