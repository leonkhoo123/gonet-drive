import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useViewportLayout } from "./useViewportLayout";
import { installViewport } from "@/test/pageTestUtils";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("useViewportLayout", () => {
  it.each([
    [375, "mobile", true, false, false, true],
    [744, "mobile", true, false, false, true],
    [767, "mobile", true, false, false, true],
    [767.5, "mobile", true, false, false, true],
    [768, "compact", false, true, false, true],
    [800, "compact", false, true, false, true],
    [1023, "compact", false, true, false, true],
    [1023.5, "compact", false, true, false, true],
    [1024, "desktop", false, false, true, false],
    [1280, "desktop", false, false, true, false],
  ] as const)(
    "maps width %spx to %s",
    (width, tier, isMobile, isCompact, isDesktop, useMobileRows) => {
      installViewport({ width });
      const { result } = renderHook(() => useViewportLayout());

      expect(result.current.tier).toBe(tier);
      expect(result.current.isMobile).toBe(isMobile);
      expect(result.current.isCompact).toBe(isCompact);
      expect(result.current.isDesktop).toBe(isDesktop);
      expect(result.current.useMobileRows).toBe(useMobileRows);
    },
  );

  it("is driven by width only, never coarse pointer", () => {
    installViewport({ width: 1280, coarse: true });
    const { result } = renderHook(() => useViewportLayout());

    expect(result.current.tier).toBe("desktop");
    expect(result.current.useMobileRows).toBe(false);
  });

  it("reacts to viewport changes", () => {
    const viewport = installViewport({ width: 375 });
    const { result } = renderHook(() => useViewportLayout());
    expect(result.current.tier).toBe("mobile");

    act(() => { viewport.setViewport({ width: 800 }); });
    expect(result.current.tier).toBe("compact");

    act(() => { viewport.setViewport({ width: 1280 }); });
    expect(result.current.tier).toBe("desktop");

    act(() => { viewport.setViewport({ width: 375 }); });
    expect(result.current.tier).toBe("mobile");
  });

  it("removes media query listeners on unmount", () => {
    const addEventListener = vi.fn();
    const removeEventListener = vi.fn();
    vi.stubGlobal("matchMedia", vi.fn((query: string) => ({
      matches: false,
      media: query,
      addEventListener,
      removeEventListener,
    })));

    const { unmount } = renderHook(() => useViewportLayout());
    expect(addEventListener).toHaveBeenCalledTimes(3);

    unmount();
    expect(removeEventListener).toHaveBeenCalledTimes(3);
  });
});
