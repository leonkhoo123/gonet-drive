import { useCallback, useEffect, useState } from "react";

const SCROLL_THRESHOLD = 20;

/**
 * Observes the real internal list scroller. The mobile header is an overlay,
 * so scrolling does not replace or remount the virtualized list.
 */
export function useMobileScrollState(resetKey: string) {
  const [scrollElement, setScrollElement] = useState<HTMLDivElement | null>(null);
  const [isScrolled, setIsScrolled] = useState(false);
  const [chromeHeight, setChromeHeightState] = useState(0);

  useEffect(() => {
    if (!scrollElement) return;

    const updateScrollState = () => {
      setIsScrolled(scrollElement.scrollTop > SCROLL_THRESHOLD);
    };

    updateScrollState();
    scrollElement.addEventListener("scroll", updateScrollState, { passive: true });
    return () => { scrollElement.removeEventListener("scroll", updateScrollState); };
  }, [scrollElement]);

  useEffect(() => {
    setIsScrolled(false);
  }, [resetKey]);

  const setChromeHeight = useCallback((height: number) => {
    if (height > 0) {
      setChromeHeightState((current) => current === height ? current : height);
    }
  }, []);

  return {
    scrollElement,
    setScrollElement,
    isScrolled,
    chromeHeight,
    setChromeHeight,
  };
}
