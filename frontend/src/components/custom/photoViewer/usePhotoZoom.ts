import React, { useState, useCallback, useRef, useEffect } from "react";

const SWIPE_THRESHOLD = 80; // px to trigger prev/next on swipe
const SWIPE_CLOSE_THRESHOLD = 100; // px vertical to trigger close
const SWIPE_CLOSE_VELOCITY = 0.5; // px/ms flick threshold
const MAX_ZOOM = 5;
const ZOOM_EPSILON = 1.02;

interface UsePhotoZoomOptions {
  containerRef: React.RefObject<HTMLDivElement | null>;
  imgRef: React.RefObject<HTMLImageElement | null>;
  isOpen: boolean;
  resetKey: unknown;
  zoomedRef: React.RefObject<boolean>;
  goPrev: () => void;
  goNext: () => void;
  triggerSwipeClose: () => void;
  setShowUI: React.Dispatch<React.SetStateAction<boolean>>;
}

export function usePhotoZoom({
  containerRef,
  imgRef,
  isOpen,
  resetKey,
  zoomedRef,
  goPrev,
  goNext,
  triggerSwipeClose,
  setShowUI,
}: UsePhotoZoomOptions) {
  const [isZoomed, setIsZoomed] = useState(false);
  const scaleRef = useRef(1);
  const panRef = useRef({ x: 0, y: 0 });
  const pinchRef = useRef<{
    startDist: number;
    startScale: number;
    startPan: { x: number; y: number };
    startMidRel: { x: number; y: number };
  } | null>(null);
  const panTouchRef = useRef<{ lastX: number; lastY: number } | null>(null);
  const zoomResetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const swipeHandled = useRef(false);
  const touchStartX = useRef(0);
  const touchStartY = useRef(0);
  const touchStartTime = useRef(0);

  const applyTransform = useCallback(
    (scale: number, pan: { x: number; y: number }) => {
      const img = imgRef.current;
      if (!img) return;
      if (zoomResetTimerRef.current) {
        clearTimeout(zoomResetTimerRef.current);
        zoomResetTimerRef.current = null;
      }
      img.style.transition = "";
      img.style.transform = `translate(${pan.x.toString()}px, ${pan.y.toString()}px) scale(${scale.toString()})`;
    },
    [imgRef]
  );

  const clampPan = useCallback(
    (pan: { x: number; y: number }, scale: number) => {
      const container = containerRef.current;
      const img = imgRef.current;
      if (!container || !img) return pan;
      const vw = container.clientWidth;
      const vh = container.clientHeight;
      const natW = img.naturalWidth || vw;
      const natH = img.naturalHeight || vh;
      const ratio = natW / natH;
      const containerRatio = vw / vh;
      let renderedW: number;
      let renderedH: number;
      if (ratio > containerRatio) {
        renderedW = vw;
        renderedH = vw / ratio;
      } else {
        renderedH = vh;
        renderedW = vh * ratio;
      }
      const maxX = Math.max(0, (renderedW * scale - vw) / 2);
      const maxY = Math.max(0, (renderedH * scale - vh) / 2);
      return {
        x: Math.min(maxX, Math.max(-maxX, pan.x)),
        y: Math.min(maxY, Math.max(-maxY, pan.y)),
      };
    },
    [containerRef, imgRef]
  );

  const updateZoomFlag = useCallback(
    (scale: number) => {
      const zoomed = scale > ZOOM_EPSILON;
      if (zoomed === zoomedRef.current) return;
      zoomedRef.current = zoomed;
      setIsZoomed(zoomed);
      if (!zoomed) setShowUI(true);
    },
    [setShowUI, zoomedRef]
  );

  const resetZoom = useCallback(
    (animate = false) => {
      const wasZoomed = zoomedRef.current || scaleRef.current > ZOOM_EPSILON;
      pinchRef.current = null;
      panTouchRef.current = null;
      scaleRef.current = 1;
      panRef.current = { x: 0, y: 0 };
      zoomedRef.current = false;
      setIsZoomed(false);
      if (wasZoomed) setShowUI(true);
      if (zoomResetTimerRef.current) {
        clearTimeout(zoomResetTimerRef.current);
        zoomResetTimerRef.current = null;
      }
      const img = imgRef.current;
      if (img) {
        if (animate) {
          img.style.transition = "transform 180ms ease-out";
          img.style.transform = "";
          const el = img;
          zoomResetTimerRef.current = setTimeout(() => {
            if (imgRef.current === el) el.style.transition = "";
            zoomResetTimerRef.current = null;
          }, 200);
        } else {
          img.style.transition = "";
          img.style.transform = "";
        }
      }
    },
    [imgRef, setShowUI, zoomedRef]
  );

  useEffect(() => {
    resetZoom(false);
  }, [resetKey, isOpen, resetZoom]);

  useEffect(() => {
    return () => {
      if (zoomResetTimerRef.current) {
        clearTimeout(zoomResetTimerRef.current);
        zoomResetTimerRef.current = null;
      }
    };
  }, []);

  const handleTouchStart = useCallback(
    (e: React.TouchEvent) => {
      const container = containerRef.current;
      if (e.touches.length === 2 && container) {
        const rect = container.getBoundingClientRect();
        const t1 = e.touches[0];
        const t2 = e.touches[1];
        const dist = Math.hypot(
          t2.clientX - t1.clientX,
          t2.clientY - t1.clientY
        );
        const midX = (t1.clientX + t2.clientX) / 2;
        const midY = (t1.clientY + t2.clientY) / 2;
        pinchRef.current = {
          startDist: dist || 1,
          startScale: scaleRef.current,
          startPan: { ...panRef.current },
          startMidRel: {
            x: midX - (rect.left + rect.width / 2),
            y: midY - (rect.top + rect.height / 2),
          },
        };
        panTouchRef.current = null;
        swipeHandled.current = true;
        return;
      }
      if (e.touches.length === 1) {
        const t = e.touches[0];
        if (zoomedRef.current || scaleRef.current > ZOOM_EPSILON) {
          panTouchRef.current = { lastX: t.clientX, lastY: t.clientY };
          swipeHandled.current = true;
          return;
        }
        touchStartX.current = t.clientX;
        touchStartY.current = t.clientY;
        touchStartTime.current = Date.now();
        swipeHandled.current = false;
      }
    },
    [containerRef, zoomedRef]
  );

  const handleTouchMove = useCallback(
    (e: React.TouchEvent) => {
      const container = containerRef.current;
      if (!container) return;

      if (e.touches.length === 2 && pinchRef.current) {
        const rect = container.getBoundingClientRect();
        const t1 = e.touches[0];
        const t2 = e.touches[1];
        const dist =
          Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY) || 1;
        const midX = (t1.clientX + t2.clientX) / 2;
        const midY = (t1.clientY + t2.clientY) / 2;
        const p = pinchRef.current;
        const newScale = Math.max(
          1,
          Math.min(MAX_ZOOM, p.startScale * (dist / p.startDist))
        );
        // Keep the image point under the pinch midpoint anchored
        const p0x = (p.startMidRel.x - p.startPan.x) / p.startScale;
        const p0y = (p.startMidRel.y - p.startPan.y) / p.startScale;
        const midRelX = midX - (rect.left + rect.width / 2);
        const midRelY = midY - (rect.top + rect.height / 2);
        const rawPan = {
          x: midRelX - newScale * p0x,
          y: midRelY - newScale * p0y,
        };
        const pan = clampPan(rawPan, newScale);
        scaleRef.current = newScale;
        panRef.current = pan;
        applyTransform(newScale, pan);
        updateZoomFlag(newScale);
        swipeHandled.current = true;
        return;
      }

      if (
        e.touches.length === 1 &&
        panTouchRef.current &&
        scaleRef.current > ZOOM_EPSILON
      ) {
        const t = e.touches[0];
        const dx = t.clientX - panTouchRef.current.lastX;
        const dy = t.clientY - panTouchRef.current.lastY;
        panTouchRef.current = { lastX: t.clientX, lastY: t.clientY };
        const pan = clampPan(
          { x: panRef.current.x + dx, y: panRef.current.y + dy },
          scaleRef.current
        );
        panRef.current = pan;
        applyTransform(scaleRef.current, pan);
        swipeHandled.current = true;
      }
    },
    [applyTransform, clampPan, containerRef, updateZoomFlag]
  );

  const handleTouchEnd = useCallback(
    (e: React.TouchEvent) => {
      if (e.touches.length >= 2) return;
      // End of pinch: hand off to pan if one finger remains
      if (pinchRef.current) {
        if (e.touches.length === 1) {
          const t = e.touches[0];
          pinchRef.current = null;
          if (scaleRef.current <= ZOOM_EPSILON) {
            resetZoom(true);
            swipeHandled.current = true;
            touchStartTime.current = Date.now();
            return;
          }
          panTouchRef.current = { lastX: t.clientX, lastY: t.clientY };
          swipeHandled.current = true;
          return;
        }
        if (e.touches.length === 0) {
          pinchRef.current = null;
          panTouchRef.current = null;
          if (scaleRef.current <= ZOOM_EPSILON) {
            resetZoom(true);
          } else {
            updateZoomFlag(scaleRef.current);
          }
          swipeHandled.current = true;
          touchStartTime.current = Date.now();
          return;
        }
      }

      if (panTouchRef.current) {
        if (e.touches.length === 1) {
          const t = e.touches[0];
          panTouchRef.current = { lastX: t.clientX, lastY: t.clientY };
          return;
        }
        if (e.touches.length === 0) {
          panTouchRef.current = null;
          if (scaleRef.current <= ZOOM_EPSILON) resetZoom(true);
          swipeHandled.current = true;
          touchStartTime.current = Date.now();
          return;
        }
      }

      if (zoomedRef.current || scaleRef.current > ZOOM_EPSILON) return;
      if (swipeHandled.current) return;
      const deltaX = e.changedTouches[0].clientX - touchStartX.current;
      const deltaY = e.changedTouches[0].clientY - touchStartY.current;
      const elapsed = Date.now() - touchStartTime.current;

      // Vertical swipe-down close (mobile only)
      if (deltaY > SWIPE_CLOSE_THRESHOLD && Math.abs(deltaY) > Math.abs(deltaX)) {
        swipeHandled.current = true;
        triggerSwipeClose();
        return;
      }
      if (
        deltaY > 0 &&
        elapsed > 0 &&
        deltaY / elapsed > SWIPE_CLOSE_VELOCITY &&
        Math.abs(deltaY) > Math.abs(deltaX)
      ) {
        swipeHandled.current = true;
        triggerSwipeClose();
        return;
      }

      // Horizontal swipe prev/next
      if (Math.abs(deltaX) > SWIPE_THRESHOLD) {
        swipeHandled.current = true;
        if (deltaX > 0) {
          goPrev();
        } else {
          goNext();
        }
      }
    },
    [goNext, goPrev, resetZoom, triggerSwipeClose, updateZoomFlag, zoomedRef]
  );

  const handleTouchCancel = useCallback(() => {
    pinchRef.current = null;
    panTouchRef.current = null;
    if (scaleRef.current <= ZOOM_EPSILON) {
      resetZoom(true);
    }
    swipeHandled.current = true;
  }, [resetZoom]);

  return {
    isZoomed,
    swipeHandled,
    handleTouchStart,
    handleTouchMove,
    handleTouchEnd,
    handleTouchCancel,
    resetZoom,
  };
}
