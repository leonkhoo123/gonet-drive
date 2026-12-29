import { useEffect, useState } from "react";

const MOBILE_VIEWPORT_QUERY = "(max-width: 767px)";

function matchesMobileViewport(): boolean {
  return typeof window !== "undefined" && window.matchMedia(MOBILE_VIEWPORT_QUERY).matches;
}

/** Matches the existing Tailwind md breakpoint (768px). */
export function useMobileViewport(): boolean {
  const [isMobileViewport, setIsMobileViewport] = useState(matchesMobileViewport);

  useEffect(() => {
    const mediaQuery = window.matchMedia(MOBILE_VIEWPORT_QUERY);
    const handleChange = () => { setIsMobileViewport(mediaQuery.matches); };

    handleChange();
    mediaQuery.addEventListener("change", handleChange);
    return () => { mediaQuery.removeEventListener("change", handleChange); };
  }, []);

  return isMobileViewport;
}
