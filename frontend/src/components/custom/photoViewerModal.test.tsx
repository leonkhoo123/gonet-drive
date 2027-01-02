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
  Reflect.deleteProperty(Element.prototype, "scrollIntoView");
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

function thumbUrlFor(name: string) {
  return `http://localhost/photo/thumbnail/${name}`;
}

function previewUrlFor(name: string) {
  return `http://localhost/photo/preview/${name}`;
}

function playUrlFor(name: string) {
  return `http://localhost/photo/play/${name}`;
}

function findPreload(url: string) {
  const preload = createdImages.find((candidate) => candidate.src === url);
  if (!preload) throw new Error(`Expected preload for ${url}`);
  return preload;
}

function finishLoad(image: MockImageInstance, naturalWidth = 800) {
  act(() => {
    image.naturalWidth = naturalWidth;
    image.onload?.();
  });
}

function failLoad(image: MockImageInstance) {
  act(() => {
    image.onerror?.();
  });
}

function stubScrollIntoView() {
  Element.prototype.scrollIntoView = vi.fn();
}

function findThumbnailButton(container: HTMLElement, name: string) {
  const src = thumbUrlFor(name);
  const button = Array.from(container.querySelectorAll<HTMLButtonElement>("button")).find(
    (candidate) => candidate.querySelector("img")?.src === src,
  );
  if (!button) throw new Error(`Expected thumbnail button for ${name}`);
  return button;
}

const THUMB_URL = thumbUrlFor("one.jpg");
const PREVIEW_URL = previewUrlFor("one.jpg");
const ORIGINAL_URL = playUrlFor("one.jpg");

describe("PhotoViewerModal preview loading", () => {
  it("starts with the thumbnail displayed and preloads preview and original", () => {
    mockImageLoading();
    const { container } = renderModal(photos[0]);

    expect(findMainImage(container).src).toBe(THUMB_URL);
    expect(findPreload(PREVIEW_URL).src).toBe(PREVIEW_URL);
    expect(findPreload(ORIGINAL_URL).src).toBe(ORIGINAL_URL);
    for (const img of container.querySelectorAll<HTMLImageElement>("button img")) {
      expect(img.src).toMatch(/\/photo\/thumbnail\//);
    }
  });

  it("promotes the main image to the preview when it finishes preloading", () => {
    mockImageLoading();
    const { container } = renderModal(photos[0]);

    expect(findMainImage(container).src).toBe(THUMB_URL);
    finishLoad(findPreload(PREVIEW_URL));

    expect(findMainImage(container).src).toBe(PREVIEW_URL);
  });

  it("keeps the thumbnail displayed when the preview fails", () => {
    mockImageLoading();
    const { container } = renderModal(photos[0]);

    failLoad(findPreload(PREVIEW_URL));

    expect(findMainImage(container).src).toBe(THUMB_URL);
  });

  it("promotes the main image to the original when HD finishes preloading", () => {
    mockImageLoading();
    const { container } = renderModal(photos[0]);

    finishLoad(findPreload(ORIGINAL_URL), 1600);

    expect(findMainImage(container).src).toBe(ORIGINAL_URL);
  });

  it("reuses the same main image node across src swaps and preserves zoom transform", () => {
    mockImageLoading();
    const { container } = renderModal(photos[0]);
    const mainImage = findMainImage(container);
    mainImage.style.transform = "translate(10px, 20px) scale(2)";

    finishLoad(findPreload(PREVIEW_URL));

    expect(findMainImage(container)).toBe(mainImage);
    expect(mainImage.src).toBe(PREVIEW_URL);
    expect(mainImage.style.transform).toBe("translate(10px, 20px) scale(2)");

    finishLoad(findPreload(ORIGINAL_URL), 1600);

    expect(findMainImage(container)).toBe(mainImage);
    expect(mainImage.src).toBe(ORIGINAL_URL);
    expect(mainImage.style.transform).toBe("translate(10px, 20px) scale(2)");
  });

  it("keeps the preview preload alive when HD loads first and lets HD win", () => {
    mockImageLoading();
    const { container } = renderModal(photos[0]);
    const preview = findPreload(PREVIEW_URL);
    const original = findPreload(ORIGINAL_URL);

    finishLoad(original, 1600);

    expect(findMainImage(container).src).toBe(ORIGINAL_URL);
    expect(createdImages.filter((img) => img.src === PREVIEW_URL)).toHaveLength(1);
    expect(preview.onload).not.toBeNull();

    finishLoad(preview);

    expect(findMainImage(container).src).toBe(ORIGINAL_URL);
  });

  it("keeps the preview displayed when HD preload fails", () => {
    mockImageLoading();
    const { container } = renderModal(photos[0]);

    finishLoad(findPreload(PREVIEW_URL));
    failLoad(findPreload(ORIGINAL_URL));

    expect(findMainImage(container).src).toBe(PREVIEW_URL);
    expect(screen.queryByText("Failed to load image")).not.toBeInTheDocument();
  });

  it("keeps the thumbnail displayed when HD preload fails before preview is ready", () => {
    mockImageLoading();
    const { container } = renderModal(photos[0]);

    failLoad(findPreload(ORIGINAL_URL));

    expect(findMainImage(container).src).toBe(THUMB_URL);
    expect(container.querySelector(".animate-spin")).not.toBeInTheDocument();
  });

  it("keeps the loaded preview when the main img reports a late error", () => {
    mockImageLoading();
    const { container } = renderModal(photos[0]);
    finishLoad(findPreload(PREVIEW_URL));

    const mainImage = findMainImage(container);
    expect(mainImage.src).toBe(PREVIEW_URL);
    fireEvent.error(mainImage);

    expect(findMainImage(container).src).toBe(PREVIEW_URL);
  });

  it("keeps the spinner while preview is pending after thumbnail and HD fail, then shows error only when preview fails", () => {
    mockImageLoading();
    const { container } = renderModal(photos[0]);

    fireEvent.error(findMainImage(container));
    expect(container.querySelector(".animate-spin")).toBeInTheDocument();
    expect(screen.queryByText("Failed to load image")).not.toBeInTheDocument();

    failLoad(findPreload(ORIGINAL_URL));
    expect(container.querySelector(".animate-spin")).toBeInTheDocument();
    expect(screen.queryByText("Failed to load image")).not.toBeInTheDocument();

    failLoad(findPreload(PREVIEW_URL));
    expect(container.querySelector(".animate-spin")).not.toBeInTheDocument();
    expect(screen.getByText("Failed to load image")).toBeInTheDocument();
  });

  it("does not downgrade the image when clicking the already-active thumbnail", () => {
    mockImageLoading();
    const { container } = renderModal(photos[0]);
    finishLoad(findPreload(PREVIEW_URL));

    expect(findMainImage(container).src).toBe(PREVIEW_URL);
    fireEvent.click(findThumbnailButton(container, "one.jpg"));
    expect(findMainImage(container).src).toBe(PREVIEW_URL);
  });

  it("ignores stale preload callbacks after navigating to another photo", () => {
    mockImageLoading();
    const { container } = renderModal(photos[0]);
    const stalePreviewOnload = findPreload(PREVIEW_URL).onload;
    const staleOriginalOnload = findPreload(ORIGINAL_URL).onload;

    fireEvent.click(findDesktopArrow("next"));
    expect(screen.getByText("2 / 3")).toBeInTheDocument();

    act(() => {
      stalePreviewOnload?.();
      staleOriginalOnload?.();
    });
    expect(findMainImage(container).src).toBe(thumbUrlFor("two.jpg"));

    finishLoad(findPreload(previewUrlFor("two.jpg")));
    expect(findMainImage(container).src).toBe(previewUrlFor("two.jpg"));
  });

  it("settles to an error when the thumbnail failed and higher layers never finish", () => {
    stubScrollIntoView();
    vi.useFakeTimers();
    mockImageLoading();
    const { container } = renderModal(photos[0]);

    fireEvent.error(findMainImage(container));
    expect(container.querySelector(".animate-spin")).toBeInTheDocument();
    expect(screen.queryByText("Failed to load image")).not.toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(30_000);
    });

    expect(container.querySelector(".animate-spin")).not.toBeInTheDocument();
    expect(screen.getByText("Failed to load image")).toBeInTheDocument();
  });

  it("settles to an error when the thumbnail hangs and higher layers fail", () => {
    stubScrollIntoView();
    vi.useFakeTimers();
    mockImageLoading();
    const { container } = renderModal(photos[0]);

    failLoad(findPreload(PREVIEW_URL));
    failLoad(findPreload(ORIGINAL_URL));
    expect(container.querySelector(".animate-spin")).not.toBeInTheDocument();
    expect(screen.queryByText("Failed to load image")).not.toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(30_000);
    });

    expect(screen.getByText("Failed to load image")).toBeInTheDocument();
  });

  it("clears the stall timer when navigating away and back", () => {
    stubScrollIntoView();
    vi.useFakeTimers();
    mockImageLoading();
    const { container } = renderModal(photos[0]);

    fireEvent.error(findMainImage(container));
    act(() => {
      vi.advanceTimersByTime(29_000);
    });

    fireEvent.click(findDesktopArrow("next"));
    expect(screen.getByText("2 / 3")).toBeInTheDocument();
    act(() => {
      vi.advanceTimersByTime(500);
    });
    fireEvent.click(findDesktopArrow("prev"));
    expect(screen.getByText("1 / 3")).toBeInTheDocument();
    fireEvent.error(findMainImage(container));

    act(() => {
      vi.advanceTimersByTime(2_000);
    });

    expect(container.querySelector(".animate-spin")).toBeInTheDocument();
    expect(screen.queryByText("Failed to load image")).not.toBeInTheDocument();
  });

  it("clears thumbnail errors when navigating away and back", () => {
    mockImageLoading();
    const { container } = renderModal(photos[0]);

    fireEvent.error(findMainImage(container));
    expect(container.querySelector(".animate-spin")).toBeInTheDocument();

    fireEvent.click(findDesktopArrow("next"));
    expect(container.querySelector(".animate-spin")).not.toBeInTheDocument();

    fireEvent.click(findDesktopArrow("prev"));
    expect(container.querySelector(".animate-spin")).not.toBeInTheDocument();
  });

  it("reloads preloads and resets to the thumbnail when reopened for the same photo", () => {
    mockImageLoading();
    const { container, rerender } = render(
      <PhotoViewerModal
        initialFile={photos[0]}
        allItems={photos}
        isOpen
        onClose={vi.fn()}
      />,
    );

    finishLoad(findPreload(PREVIEW_URL));
    finishLoad(findPreload(ORIGINAL_URL), 1600);
    expect(findMainImage(container).src).toBe(ORIGINAL_URL);

    fireEvent.click(findDesktopArrow("next"));
    expect(screen.getByText("2 / 3")).toBeInTheDocument();
    fireEvent.error(findMainImage(container));
    expect(container.querySelector(".animate-spin")).toBeInTheDocument();

    rerender(
      <PhotoViewerModal
        initialFile={photos[0]}
        allItems={photos}
        isOpen={false}
        onClose={vi.fn()}
      />,
    );
    rerender(
      <PhotoViewerModal
        initialFile={photos[0]}
        allItems={photos}
        isOpen
        onClose={vi.fn()}
      />,
    );

    expect(screen.getByText("1 / 3")).toBeInTheDocument();
    expect(findMainImage(container).src).toBe(THUMB_URL);
    expect(container.querySelector(".animate-spin")).not.toBeInTheDocument();
    expect(screen.queryByText("Failed to load image")).not.toBeInTheDocument();
    expect(createdImages.filter((img) => img.src === previewUrlFor("two.jpg"))).toHaveLength(1);
    expect(createdImages.filter((img) => img.src === ORIGINAL_URL)).toHaveLength(2);

    const previews = createdImages.filter((img) => img.src === PREVIEW_URL);
    expect(previews).toHaveLength(2);
    finishLoad(previews[previews.length - 1]);
    expect(findMainImage(container).src).toBe(PREVIEW_URL);
  });
});
