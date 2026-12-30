import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import {
  MobileBreadcrumb,
  type MobileBreadcrumbSegment,
} from "./MobileBreadcrumb";

const rootIcon = <span aria-hidden="true">H</span>;

function renderBreadcrumb({
  rootLabel = "Home",
  rootPath = "/",
  segments = [] as MobileBreadcrumbSegment[],
  isScrolled = false,
} = {}) {
  const onNavigate = vi.fn();
  const view = render(
    <MobileBreadcrumb
      rootLabel={rootLabel}
      rootIcon={rootIcon}
      rootPath={rootPath}
      segments={segments}
      onNavigate={onNavigate}
      isScrolled={isScrolled}
    />,
  );
  return { ...view, onNavigate };
}

describe("MobileBreadcrumb", () => {
  it("shows the root icon and label at the root path", () => {
    const { onNavigate } = renderBreadcrumb();

    const rootButton = screen.getByRole("button", { name: "Home" });
    expect(rootButton).toHaveAttribute("aria-current", "page");
    expect(rootButton).toHaveAttribute("title", "Home");
    expect(rootButton).toContainElement(screen.getByText("Home"));
    expect(rootButton.querySelector("[data-mobile-breadcrumb-root-label]")).toHaveTextContent("Home");
    expect(rootButton).toHaveClass("gap-1.5", "font-medium", "text-[15px]", "leading-5", "h-12");

    fireEvent.click(rootButton);
    expect(onNavigate).toHaveBeenCalledWith("/");
  });

  it("shows an icon-only, accessible root inside folders and omits the label", () => {
    const { onNavigate } = renderBreadcrumb({
      segments: [{ label: "Documents", path: "/Documents", isCurrent: true }],
    });

    const rootButton = screen.getByRole("button", { name: "Home" });
    expect(rootButton).not.toHaveAttribute("aria-current");
    expect(rootButton).toHaveAttribute("title", "Home");
    expect(rootButton).not.toHaveClass("gap-1.5");
    expect(rootButton).toHaveClass("font-normal", "text-[15px]", "leading-5");
    expect(rootButton.querySelector("[data-mobile-breadcrumb-root-label]")).toBeNull();
    expect(screen.queryByText("Home")).toBeNull();
    expect(rootButton).toContainElement(screen.getByText("H"));

    fireEvent.click(rootButton);
    expect(onNavigate).toHaveBeenCalledWith("/");
  });

  it("shows root labels for non-Home roots only at the root", () => {
    const { rerender } = render(
      <MobileBreadcrumb
        rootLabel="Recycle Bin"
        rootIcon={rootIcon}
        segments={[]}
        onNavigate={vi.fn()}
        isScrolled={false}
      />,
    );

    expect(screen.getByRole("button", { name: "Recycle Bin" })).toContainElement(screen.getByText("Recycle Bin"));

    rerender(
      <MobileBreadcrumb
        rootLabel="Recycle Bin"
        rootIcon={rootIcon}
        segments={[{ label: "Old", path: "/Old", isCurrent: true }]}
        onNavigate={vi.fn()}
        isScrolled={false}
      />,
    );

    expect(screen.getByRole("button", { name: "Recycle Bin" })).toBeInTheDocument();
    expect(screen.queryByText("Recycle Bin")).toBeNull();
  });

  it("pins the root icon and its separator outside the scrollable segment trail", () => {
    renderBreadcrumb({
      segments: [
        { label: "A", path: "/A", isCurrent: false },
        { label: "B", path: "/A/B", isCurrent: true },
      ],
    });

    const rootGroup = document.querySelector<HTMLElement>("[data-mobile-breadcrumb-root-group]");
    const rootButton = screen.getByRole("button", { name: "Home" });
    const scroller = document.querySelector<HTMLElement>("[data-mobile-breadcrumb-scroll]");
    const rootSeparator = document.querySelector<HTMLElement>("[data-mobile-breadcrumb-root-separator]");

    expect(rootGroup).toContainElement(rootButton);
    expect(rootGroup).toContainElement(rootSeparator);
    expect(scroller).not.toContainElement(rootButton);
    expect(scroller).not.toContainElement(rootSeparator);
    expect(scroller).toContainElement(screen.getByRole("button", { name: "A" }));
    expect(scroller).toContainElement(screen.getByRole("button", { name: "B" }));
    expect(scroller?.querySelectorAll("svg")).toHaveLength(1);
  });

  it("auto-scrolls deep paths to the trailing current segment and does not reset user scroll unnecessarily", () => {
    vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockReturnValue(640);
    const segments: MobileBreadcrumbSegment[] = [
      { label: "A", path: "/A", isCurrent: false },
      { label: "B", path: "/A/B", isCurrent: false },
      { label: "C", path: "/A/B/C", isCurrent: true },
    ];
    const onNavigate = vi.fn();
    const { rerender } = render(
      <MobileBreadcrumb
        rootLabel="Home"
        rootIcon={rootIcon}
        segments={segments}
        onNavigate={onNavigate}
        isScrolled={false}
      />,
    );

    const scroller = document.querySelector<HTMLElement>("[data-mobile-breadcrumb-scroll]");
    expect(scroller?.scrollLeft).toBe(640);

    // A user scrolls back to an ancestor, then the chrome updates for an
    // unrelated reason (scrolling the file list). The scroll offset stays put.
    if (scroller) scroller.scrollLeft = 120;
    rerender(
      <MobileBreadcrumb
        rootLabel="Home"
        rootIcon={rootIcon}
        segments={segments}
        onNavigate={onNavigate}
        isScrolled
      />,
    );
    expect(scroller?.scrollLeft).toBe(120);

    // Navigating deeper changes the path and snaps back to the current end.
    rerender(
      <MobileBreadcrumb
        rootLabel="Home"
        rootIcon={rootIcon}
        segments={[...segments, { label: "D", path: "/A/B/C/D", isCurrent: true }]}
        onNavigate={onNavigate}
        isScrolled
      />,
    );
    expect(scroller?.scrollLeft).toBe(640);

    fireEvent.click(screen.getByRole("button", { name: "C" }));
    fireEvent.click(screen.getByRole("button", { name: "D" }));
    expect(onNavigate).toHaveBeenNthCalledWith(1, "/A/B/C");
    expect(onNavigate).toHaveBeenNthCalledWith(2, "/A/B/C/D");
  });

  it("keeps aria-current on the current segment and navigates to clicked segments", () => {
    const { onNavigate } = renderBreadcrumb({
      rootPath: "/",
      segments: [
        { label: "A", path: "/A", isCurrent: false },
        { label: "B", path: "/A/B", isCurrent: true },
      ],
    });

    const current = screen.getByRole("button", { name: "B" });
    expect(current).toHaveAttribute("aria-current", "page");
    expect(current).toHaveClass("font-medium", "text-primary", "text-[15px]", "leading-5");
    const ancestor = screen.getByRole("button", { name: "A" });
    expect(ancestor).not.toHaveAttribute("aria-current");
    expect(ancestor).toHaveClass("font-normal", "text-muted-foreground", "text-[15px]", "leading-5");

    fireEvent.click(screen.getByRole("button", { name: "A" }));
    expect(onNavigate).toHaveBeenCalledWith("/A");
  });
});
