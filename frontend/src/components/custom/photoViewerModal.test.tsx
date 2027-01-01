import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { FileInterface } from "@/api/api-file";
import { PhotoViewerModal } from "./photoViewerModal";

vi.mock("@/api/api-file", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/api/api-file")>();
  return {
    ...actual,
    downloadFiles: vi.fn(),
  };
});

vi.mock("@/hooks/useDialogHistory", () => ({
  useDialogHistory: vi.fn(),
}));

vi.mock("@/hooks/useForceDarkStatusBar", () => ({
  useForceDarkStatusBar: vi.fn(),
}));

function makePhoto(name: string): FileInterface {
  return {
    name,
    type: "file",
    size: 1024,
    modified: "2026-12-29T10:00:00Z",
    url: `http://localhost/photo/play/${name}`,
    path: `/${name}`,
    media_type: "photo",
  };
}

const photos = [makePhoto("one.jpg"), makePhoto("two.jpg"), makePhoto("three.jpg")];

function renderModal(initialFile: FileInterface) {
  return render(
    <PhotoViewerModal
      initialFile={initialFile}
      allItems={photos}
      isOpen
      onClose={vi.fn()}
    />,
  );
}

function findSideHitZone(direction: "prev" | "next") {
  const button = document.querySelector<HTMLButtonElement>(`[data-nav-hit="${direction}"]`);
  if (!button) throw new Error(`Expected ${direction} side hit zone`);
  return button;
}

function findDesktopArrow(direction: "prev" | "next") {
  const button = document.querySelector<HTMLButtonElement>(`[data-nav-arrow="${direction}"]`);
  if (!button) throw new Error(`Expected ${direction} desktop arrow`);
  return button;
}

function findMainImage(container: HTMLElement) {
  const img = container.querySelector<HTMLImageElement>("img.w-full.h-full.object-contain");
  if (!img) throw new Error("Expected main image");
  return img;
}

interface MockImageInstance {
  onload: (() => void) | null;
  onerror: (() => void) | null;
  complete: boolean;
  naturalWidth: number;
  src: string;
}

let createdImages: MockImageInstance[] = [];

function mockImageLoading() {
  createdImages = [];
  class MockImage {
    onload: (() => void) | null = null;
    onerror: (() => void) | null = null;
    complete = false;
    naturalWidth = 0;
    src = "";
    constructor() {
      createdImages.push(this);
    }
  }
  vi.stubGlobal("Image", MockImage);
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("PhotoViewerModal side navigation hit zones", () => {
  it("shows wide hit zones below desktop width and keeps precise arrows desktop-only", () => {
    renderModal(photos[0]);

    for (const direction of ["prev", "next"] as const) {
      const hitZone = findSideHitZone(direction);
      expect(hitZone).toBeInTheDocument();
      expect(hitZone).toHaveClass("lg:hidden");
      expect(hitZone).not.toHaveClass("md:hidden");

      const desktopArrow = findDesktopArrow(direction);
      expect(desktopArrow).toBeInTheDocument();
      expect(desktopArrow).toHaveClass("hidden", "lg:flex");
      expect(desktopArrow).not.toHaveClass("md:flex");
    }
  });

  it("navigates between photos when the side hit zones are clicked", () => {
    vi.useFakeTimers();
    renderModal(photos[1]);

    expect(screen.getByText("2 / 3")).toBeInTheDocument();

    fireEvent.click(findSideHitZone("prev"));
    act(() => {
      vi.advanceTimersByTime(120);
    });
    expect(screen.getByText("1 / 3")).toBeInTheDocument();

    fireEvent.click(findSideHitZone("next"));
    act(() => {
      vi.advanceTimersByTime(120);
    });
    expect(screen.getByText("2 / 3")).toBeInTheDocument();

    fireEvent.click(findSideHitZone("next"));
    act(() => {
      vi.advanceTimersByTime(120);
    });
    expect(screen.getByText("3 / 3")).toBeInTheDocument();
  });
});

describe("PhotoViewerModal preview loading", () => {
  it("requests the viewer preview for the main image and thumbnails for the strip", () => {
    mockImageLoading();
    const { container } = renderModal(photos[0]);

    expect(findMainImage(container).src).toBe("http://localhost/photo/preview/one.jpg");
    for (const img of container.querySelectorAll<HTMLImageElement>("button img")) {
      expect(img.src).toMatch(/\/photo\/thumbnail\//);
    }
  });

  it("falls back to the thumbnail when the preview fails", () => {
    mockImageLoading();
    const { container } = renderModal(photos[0]);
    const mainImage = findMainImage(container);

    expect(mainImage.src).toBe("http://localhost/photo/preview/one.jpg");
    fireEvent.error(mainImage);
    expect(findMainImage(container).src).toBe("http://localhost/photo/thumbnail/one.jpg");
  });

  it("swaps to the original image when preloading succeeds", () => {
    mockImageLoading();
    const { container } = renderModal(photos[0]);

    expect(findMainImage(container).src).toBe("http://localhost/photo/preview/one.jpg");
    expect(createdImages).toHaveLength(1);
    expect(createdImages[0].src).toBe("http://localhost/photo/play/one.jpg");

    act(() => {
      createdImages[0].naturalWidth = 1600;
      createdImages[0].onload?.();
    });

    expect(findMainImage(container).src).toBe("http://localhost/photo/play/one.jpg");
  });
});
