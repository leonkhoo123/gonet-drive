import { useEffect, useState } from "react";

export type ViewportTier = "mobile" | "compact" | "desktop";

// Fractional upper bounds cover sub-pixel viewport widths (e.g. 767.5px)
// without overlapping the next tier.
const MOBILE_QUERY = "(max-width: 767.98px)";
const COMPACT_QUERY = "(min-width: 768px) and (max-width: 1023.98px)";
const DESKTOP_QUERY = "(min-width: 1024px)";

function matchesQuery(query: string): boolean {
  return typeof window !== "undefined" && window.matchMedia(query).matches;
}

function getViewportTier(): ViewportTier {
  if (typeof window === "undefined") return "desktop";
  if (matchesQuery(MOBILE_QUERY)) return "mobile";
  if (matchesQuery(COMPACT_QUERY)) return "compact";
  if (matchesQuery(DESKTOP_QUERY)) return "desktop";
  // Fallback keeps tiers exhaustive for any fractional width that slips
  // between query bounds in unusual browser rounding.
  if (window.innerWidth < 768) return "mobile";
  if (window.innerWidth < 1024) return "compact";
  return "desktop";
}

/**
 * Pure width-based layout tiers (Tailwind md/lg breakpoints).
 * Input modality is tracked separately per event and never forces a layout tier.
 */
export function useViewportLayout() {
  const [tier, setTier] = useState<ViewportTier>(getViewportTier);

  useEffect(() => {
    const queries = [MOBILE_QUERY, COMPACT_QUERY, DESKTOP_QUERY];
    const mediaQueries = queries.map(query => window.matchMedia(query));
    const handleChange = () => { setTier(getViewportTier()); };

    handleChange();
    for (const mediaQuery of mediaQueries) {
      mediaQuery.addEventListener("change", handleChange);
    }
    return () => {
      for (const mediaQuery of mediaQueries) {
        mediaQuery.removeEventListener("change", handleChange);
      }
    };
  }, []);

  const isMobile = tier === "mobile";
  const isCompact = tier === "compact";
  const isDesktop = tier === "desktop";
  const useMobileRows = isMobile || isCompact;

  return {
    tier,
    isMobile,
    isCompact,
    isDesktop,
    useMobileRows,
  };
}
