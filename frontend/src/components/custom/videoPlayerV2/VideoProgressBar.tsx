import { memo, useRef } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";
import type { VideoProgressBarProps } from "./types";

/**
 * Seek bar with buffered/played fills, detected-event markers and an invisible
 * pointer surface for dragging. Using pointer capture instead of a native
 * range input makes the drag reliable on iOS: the value is derived from
 * `clientX`, so it cannot lag behind a native control's final change event,
 * and the capture keeps tracking when the finger leaves the thin bar.
 */
export const VideoProgressBar = memo(function VideoProgressBar({
  showControls,
  bufferedProgress,
  progress,
  duration,
  currentTime,
  events,
  onScrubStart,
  onScrubEnd,
  onScrub,
  onHoverStart,
  onHoverEnd,
}: VideoProgressBarProps) {
  const scrubRef = useRef<HTMLDivElement>(null);
  const scrubbingRef = useRef(false);
  const pointerIdRef = useRef<number | null>(null);
  const lastPercentRef = useRef(0);

  /** Client x → 0..100 across the visible bar. */
  const percentAt = (clientX: number): number => {
    const rect = scrubRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return progress;
    return Math.min(100, Math.max(0, ((clientX - rect.left) / rect.width) * 100));
  };

  const handlePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    // Primary mouse button, touch, or pen only. Ignore a second finger.
    if (e.button !== 0 || scrubbingRef.current) return;
    e.preventDefault();
    e.stopPropagation();
    scrubbingRef.current = true;
    pointerIdRef.current = e.pointerId;
    lastPercentRef.current = percentAt(e.clientX);
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Capture is best-effort; the drag still works without it.
    }
    onScrubStart();
    onScrub(lastPercentRef.current);
  };

  const handlePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!scrubbingRef.current || pointerIdRef.current !== e.pointerId) return;
    lastPercentRef.current = percentAt(e.clientX);
    onScrub(lastPercentRef.current);
  };

  const handlePointerEnd = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!scrubbingRef.current || pointerIdRef.current !== e.pointerId) return;
    e.stopPropagation();
    // A cancelled pointer can carry a meaningless clientX; commit the last
    // position the user actually dragged to instead.
    const percent =
      e.type === "pointercancel"
        ? lastPercentRef.current
        : percentAt(e.clientX);
    scrubbingRef.current = false;
    pointerIdRef.current = null;
    lastPercentRef.current = percent;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // Already released (pointercancel / capture lost).
    }
    onScrub(percent);
    onScrubEnd(percent);
  };

  return (
    <div
      className={`absolute w-full transition-all duration-300 bg-gray-700/50 z-30 ${
        showControls ? "bottom-12 h-3" : "bottom-0 h-2"
      }`}
      onMouseEnter={onHoverStart}
      onMouseLeave={onHoverEnd}
    >
      <div
        className="absolute h-full bg-gray-500 pointer-events-none"
        style={{ width: `${String(bufferedProgress)}%` }}
      />
      <div
        className="absolute h-full bg-white/70 pointer-events-none"
        style={{ width: `${String(progress)}%` }}
      />

      {/* Detected-event markers loaded from .vid_metadata/<video>_timestamps.json.
          A faint emerald tint with a crisp accent line; brighter and glowing
          while the playhead sits inside an event. */}
      {duration > 0 && events.length > 0 && (
        <div className="absolute inset-0 pointer-events-none">
          {events.map(([start, end]) => {
            const left = Math.min(100, Math.max(0, (start / duration) * 100));
            const right = Math.min(100, Math.max(left, (end / duration) * 100));
            const width = Math.max(right - left, 0.4);
            const isInside = currentTime >= start && currentTime <= end;
            return (
              <div
                key={`${String(start)}-${String(end)}`}
                className={`absolute top-0 bottom-0 rounded-[1px] border-b-2 transition-all duration-200 ${
                  isInside
                    ? "bg-emerald-300/35 border-emerald-200 shadow-[0_0_8px_rgba(52,211,153,0.85)]"
                    : "bg-emerald-400/15 border-emerald-400/70"
                }`}
                style={{ left: `${String(left)}%`, width: `${String(width)}%` }}
              />
            );
          })}
        </div>
      )}

      {/* Invisible pointer surface for tapping/dragging the seek bar. */}
      <div
        ref={scrubRef}
        role="slider"
        aria-label="Seek"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(progress)}
        className={`absolute left-0 w-full touch-none cursor-pointer ${
          showControls ? "top-0 h-[60px]" : "inset-0 h-full"
        }`}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerEnd}
        onPointerCancel={handlePointerEnd}
      />
    </div>
  );
});
