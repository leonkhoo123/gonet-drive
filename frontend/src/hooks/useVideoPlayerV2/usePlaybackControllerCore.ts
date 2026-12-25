import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { getVideoDuration } from "@/api/api-video";
import { buildCompressStreamUrl } from "@/utils/videoCompress";
import { createMseStreamer, type MseStreamer } from "./mseStream";

/**
 * Selectable playback qualities.
 *
 * - `"original"` streams the untouched file through the normal Range endpoint
 *   and seeks natively (`video.currentTime`).
 * - `480 | 720 | 1080` stream a fresh on-the-fly transcode that always starts
 *   at 0, so they are driven by a JS virtual timeline instead.
 */
export type VideoQuality = "original" | 480 | 720 | 1080;

/** Runtime guard for the `VideoQuality` union, e.g. for stored input. */
export function isVideoQuality(value: unknown): value is VideoQuality {
  return value === "original" || value === 480 || value === 720 || value === 1080;
}

/**
 * How a compressed source reaches the media element:
 * - `"native"` — `<video src>` the chunked fMP4 (Chromium/Firefox).
 * - `"mse"`    — fetch the same bytes into a SourceBuffer (WebKit/Safari).
 */
export type PlaybackTransport = "native" | "mse";

/** Delay before the first load so the modal has painted the element. */
const INITIAL_LOAD_DELAY = 100;

/** Why compressed playback was abandoned, for the UI fallback message. */
export type CompressedUnavailableReason = "busy" | "error";

export interface PlaybackControllerState {
  isPlaying: boolean;
  isBuffering: boolean;
  playbackRate: number;
  /** Absolute source duration in seconds. */
  duration: number;
  /** Absolute playhead in the source (includes any scrub preview). */
  currentTime: number;
  progress: number;
  bufferedProgress: number;
  error: string | null;
  /**
   * Set when a compressed stream could not start — the server is at transcoding
   * capacity ("busy") or the transcode failed ("error"). The player reacts by
   * falling back to `original` playback. Reset to `null` on every load.
   */
  compressedUnavailable: CompressedUnavailableReason | null;
  togglePlay: () => void;
  skip: (seconds: number) => void;
  changeSpeed: (rate: number) => void;
  /** Show a seek target in the UI without committing (native moves live). */
  previewAbsolute: (seconds: number) => void;
  /** Perform the seek at an absolute second, resuming according to intent. */
  commitSeek: (seconds: number, autoplay?: boolean) => void;
  scrubStart: () => void;
  /** Commit a seek. Optionally takes the final range value from the seek bar. */
  scrubEnd: (progressPercent?: number) => void;
  scrubTo: (progressPercent: number) => void;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * One playback controller for both delivery modes.
 *
 * The UI only ever talks in *absolute* source seconds. Internally:
 *
 *   native (original):  absoluteTime = video.currentTime
 *   compressed:         absoluteTime = streamStartTime + video.currentTime
 *
 * Seeking dispatches to `video.currentTime` in native mode, and to a fresh
 * `?start=` stream in compressed mode. Switching quality hands the current
 * absolute position across to the new mode so playback does not jump.
 *
 * The `transport` only affects how a compressed segment is loaded; the
 * timeline, actions and lifecycle are shared by the native and MSE players.
 */
export function usePlaybackControllerCore(
  videoRef: RefObject<HTMLVideoElement | null>,
  fileUrl: string,
  filePath: string,
  isOpen: boolean,
  quality: VideoQuality,
  transport: PlaybackTransport
): PlaybackControllerState {
  const isNative = quality === "original";

  const [realDuration, setRealDuration] = useState(0);
  const [nativeDuration, setNativeDuration] = useState(0);
  const [nativeTime, setNativeTime] = useState(0);
  const [nativeBuffered, setNativeBuffered] = useState(0);
  const [streamStart, setStreamStart] = useState(0);
  const [engineTime, setEngineTime] = useState(0);
  const [engineBufferedEnd, setEngineBufferedEnd] = useState(0);
  const [previewSeconds, setPreviewSeconds] = useState<number | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [error, setError] = useState<string | null>(null);
  const [compressedUnavailable, setCompressedUnavailable] =
    useState<CompressedUnavailableReason | null>(null);

  // Refs mirror the latest values so stable DOM handlers and the load effect
  // never read a stale render snapshot.
  const isNativeRef = useRef(isNative);
  const streamStartRef = useRef(0);
  const engineTimeRef = useRef(0);
  const nativeTimeRef = useRef(0);
  const realDurationRef = useRef(0);
  const previewRef = useRef<number | null>(null);
  const absoluteTimeRef = useRef(0);
  /**
   * The user's intent to be playing, tracked separately from `video.paused`.
   * The element is transiently paused while a compressed stream loads (and
   * right after opening, before the deferred autoplay starts), so deriving
   * "resume after seek" from `!video.paused` can read false mid-load and leave
   * the player stuck paused. This only changes on an explicit play/pause or a
   * load, and is what seeks resume from.
   */
  const playIntentRef = useRef(true);
  const pendingNativeSeek = useRef<number | null>(null);
  const pendingNativePlay = useRef(false);
  const loadedFileRef = useRef<string | null>(null);
  const prevQualityRef = useRef<VideoQuality>(quality);
  // Current quality, readable from stable DOM handlers without stale closures.
  const qualityRef = useRef<VideoQuality>(quality);
  // Active MSE session (only when transport === "mse" and quality is not
  // original); torn down and recreated on every seek / quality switch.
  const mseRef = useRef<MseStreamer | null>(null);

  isNativeRef.current = isNative;
  streamStartRef.current = streamStart;
  engineTimeRef.current = engineTime;
  nativeTimeRef.current = nativeTime;
  realDurationRef.current = realDuration;
  qualityRef.current = quality;

  const disposeMse = useCallback(() => {
    if (mseRef.current) {
      mseRef.current.dispose();
      mseRef.current = null;
    }
  }, []);

  /* -------------------- absolute duration from the backend -------------------- */
  useEffect(() => {
    if (!isOpen || !filePath) return;

    let cancelled = false;
    getVideoDuration(filePath)
      .then((res) => {
        if (cancelled) return;
        const duration = res.duration > 0 ? res.duration : 0;
        realDurationRef.current = duration;
        setRealDuration(duration);
      })
      .catch(() => {
        if (!cancelled) setRealDuration(0);
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen, filePath]);

  /* -------------------- media element events -------------------- */
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    const onPlay = () => { setIsPlaying(true); };
    const onPause = () => { setIsPlaying(false); };
    const onTime = () => {
      if (isNativeRef.current) {
        setNativeTime((prev) =>
          prev === video.currentTime ? prev : video.currentTime
        );
      } else {
        setEngineTime((prev) =>
          prev === video.currentTime ? prev : video.currentTime
        );
      }
    };
    const onProgress = () => {
      if (video.buffered.length === 0) return;
      const end = video.buffered.end(video.buffered.length - 1);
      if (isNativeRef.current) {
        setNativeBuffered((prev) => (prev === end ? prev : end));
      } else {
        setEngineBufferedEnd((prev) => (prev === end ? prev : end));
      }
    };
    const onLoadedMetadata = () => {
      if (!isNativeRef.current) return;
      setNativeDuration(video.duration || 0);
      const pending = pendingNativeSeek.current;
      if (pending !== null) {
        pendingNativeSeek.current = null;
        video.currentTime = pending;
      }
      // Deferred play for quality switches: seek first, then start.
      if (pendingNativePlay.current) {
        pendingNativePlay.current = false;
        video.play().catch(() => {
          setIsPlaying(false);
        });
      }
    };
    const onWaiting = () => { setIsBuffering(true); };
    const onPlaying = () => { setIsBuffering(false); };
    const onCanPlay = () => {
      setIsBuffering(false);
      // WebKit MSE: play() during load / sourceopen can reject because the
      // SourceBuffer has no data yet. Once the element reports it can play,
      // resume if the user still intends to be playing. Skip while scrubbing
      // (previewRef is non-null until scrubEnd / commitSeek). Conversely, a
      // seek made while paused must not be started by the element's autoplay
      // attribute, so keep it paused when the intent is "paused".
      if (mseRef.current) {
        if (playIntentRef.current) {
          if (previewRef.current === null && video.paused) {
            video.play().catch(() => {
              // Keep the intent; a later canplay or seek will retry.
            });
          }
        } else if (!video.paused) {
          video.pause();
        }
      }
    };
    // Native seeks (original quality) surface as seeking/seeked.
    const onSeeking = () => { setIsBuffering(true); };
    const onSeeked = () => { setIsBuffering(false); };
    const onEnded = () => { setIsPlaying(false); };
    const onError = () => {
      // Ignore the spurious error Safari fires while a source is torn down.
      if (!video.currentSrc && !mseRef.current) return;
      // A compressed load that fails (e.g. the server is at transcoding
      // capacity and returned 429, or ffmpeg could not start) must not be a
      // dead end: signal the UI to fall back to original playback instead.
      if (qualityRef.current !== "original") {
        setCompressedUnavailable("error");
        setError(null);
      } else {
        setError("Unable to load video.");
      }
      setIsBuffering(false);
    };

    video.addEventListener("play", onPlay);
    video.addEventListener("pause", onPause);
    video.addEventListener("timeupdate", onTime);
    video.addEventListener("progress", onProgress);
    video.addEventListener("loadedmetadata", onLoadedMetadata);
    video.addEventListener("waiting", onWaiting);
    video.addEventListener("playing", onPlaying);
    video.addEventListener("canplay", onCanPlay);
    video.addEventListener("seeking", onSeeking);
    video.addEventListener("seeked", onSeeked);
    video.addEventListener("ended", onEnded);
    video.addEventListener("error", onError);

    return () => {
      video.removeEventListener("play", onPlay);
      video.removeEventListener("pause", onPause);
      video.removeEventListener("timeupdate", onTime);
      video.removeEventListener("progress", onProgress);
      video.removeEventListener("loadedmetadata", onLoadedMetadata);
      video.removeEventListener("waiting", onWaiting);
      video.removeEventListener("playing", onPlaying);
      video.removeEventListener("canplay", onCanPlay);
      video.removeEventListener("seeking", onSeeking);
      video.removeEventListener("seeked", onSeeked);
      video.removeEventListener("ended", onEnded);
      video.removeEventListener("error", onError);
    };
  }, [isOpen, videoRef]);

  /* -------------------- load a source at an absolute position -------------------- */
  const loadAt = useCallback(
    (targetSeconds: number, autoplay: boolean) => {
      const video = videoRef.current;
      if (!video) return;

      // A load reflects the current play intent (autoplay on open/clip change,
      // or whatever the user last chose on a quality switch).
      playIntentRef.current = autoplay;

      const max = realDurationRef.current;
      const target =
        max > 0 ? clamp(targetSeconds, 0, max) : Math.max(0, targetSeconds);

      previewRef.current = null;
      setPreviewSeconds(null);
      setError(null);
      setCompressedUnavailable(null);

      if (quality === "original") {
        setIsBuffering(false);
        // Leaving an MSE stream behind before loading the raw file.
        disposeMse();
        if (target > 0) {
          // Mid-file quality switch: seek (and play) on metadata so the
          // switch does not flash the first frame.
          pendingNativeSeek.current = target;
          pendingNativePlay.current = autoplay;
        } else {
          pendingNativeSeek.current = null;
          pendingNativePlay.current = false;
        }
        video.src = fileUrl;
        if (target <= 0 && autoplay) {
          video.play().catch(() => {
            setIsPlaying(false);
          });
        }
        return;
      }

      video.pause();
      // Show the loading spinner immediately on a quality change / restart,
      // before the media element has had a chance to fire waiting.
      setIsBuffering(true);

      // Compressed: a fresh segment always starts at 0.
      pendingNativeSeek.current = null;
      pendingNativePlay.current = false;
      streamStartRef.current = target;
      setStreamStart(target);
      setEngineTime(0);
      setEngineBufferedEnd(0);

      const streamUrl = buildCompressStreamUrl(fileUrl, target, quality);

      // WebKit cannot play a chunked, non-seekable fMP4 through <video src>;
      // feed the same bytes into a SourceBuffer instead.
      if (transport === "mse") {
        disposeMse();
        const streamer = createMseStreamer(video, {
          onBufferedEnd: (end) => {
            setEngineBufferedEnd((prev) => (prev === end ? prev : end));
          },
          onError: () => {
            // Compressed playback failed to start; fall back to original
            // rather than showing a dead-end error.
            setError(null);
            setIsBuffering(false);
            setCompressedUnavailable("error");
          },
          onBusy: () => {
            // Server is already transcoding at capacity (HTTP 429).
            setError(null);
            setIsBuffering(false);
            setCompressedUnavailable("busy");
          },
        });
        mseRef.current = streamer;
        streamer.start(streamUrl, autoplay);
        return;
      }

      video.src = streamUrl;
      video.load();

      if (autoplay) {
        video.play().catch(() => {
          setIsPlaying(false);
        });
      }
    },
    [fileUrl, quality, transport, videoRef, disposeMse]
  );

  /* -------------------- load on open / file / quality change -------------------- */
  useEffect(() => {
    if (!isOpen || !fileUrl) {
      loadedFileRef.current = null;
      return;
    }

    const isNewFile = loadedFileRef.current !== fileUrl;
    const prevQuality = prevQualityRef.current;

    // On a quality switch, carry the absolute playhead over from the old mode.
    let target = 0;
    if (!isNewFile) {
      target =
        prevQuality === "original"
          ? nativeTimeRef.current
          : streamStartRef.current + engineTimeRef.current;
    }

    loadedFileRef.current = fileUrl;
    prevQualityRef.current = quality;

    if (isNewFile) {
      streamStartRef.current = 0;
      realDurationRef.current = 0;
      setStreamStart(0);
      setEngineTime(0);
      setEngineBufferedEnd(0);
      setNativeTime(0);
      setNativeBuffered(0);
      setNativeDuration(0);
      setRealDuration(0);
    }
    previewRef.current = null;
    setPreviewSeconds(null);
    setError(null);

    const resume = isNewFile ? true : playIntentRef.current;

    // Deferred so React StrictMode's double-invoked effect cannot start two
    // loads; the cleanup cancels the first one.
    const timer = setTimeout(
      () => { loadAt(target, resume); },
      isNewFile ? INITIAL_LOAD_DELAY : 0
    );
    return () => { clearTimeout(timer); };
  }, [isOpen, fileUrl, quality, loadAt, videoRef]);

  /* -------------------- MSE teardown -------------------- */
  // Closing the modal drops the active MSE session, which aborts the fetch and
  // lets the server cancel ffmpeg via the request context. The unmount cleanup
  // covers navigation away while the player is still open.
  useEffect(() => {
    if (!isOpen) disposeMse();
  }, [isOpen, disposeMse]);

  useEffect(() => () => { disposeMse(); }, [disposeMse]);

  /* -------------------- derived absolute timeline -------------------- */
  const duration = isNative && nativeDuration > 0 ? nativeDuration : realDuration;
  const durationRef = useRef(0);
  durationRef.current = duration;

  const virtualTime =
    realDuration > 0
      ? Math.min(streamStart + engineTime, realDuration)
      : streamStart + engineTime;
  const absoluteTime = isNative ? nativeTime : virtualTime;
  absoluteTimeRef.current = absoluteTime;

  const displayTime = previewSeconds ?? absoluteTime;
  const progress =
    duration > 0 ? clamp((displayTime / duration) * 100, 0, 100) : 0;

  const bufferedAbsolute = isNative
    ? nativeBuffered
    : realDuration > 0
      ? Math.min(streamStart + engineBufferedEnd, realDuration)
      : 0;
  const bufferedProgress =
    duration > 0 ? clamp((bufferedAbsolute / duration) * 100, 0, 100) : 0;

  /* -------------------- actions -------------------- */
  const togglePlay = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) {
      playIntentRef.current = true;
      video.play().catch(() => { setIsPlaying(false); });
    } else {
      playIntentRef.current = false;
      video.pause();
    }
  }, [videoRef]);

  const previewAbsolute = useCallback(
    (seconds: number) => {
      previewRef.current = seconds;
      setPreviewSeconds(seconds);
      // Native playback can jump immediately and cheaply; compressed cannot.
      if (isNativeRef.current) {
        const video = videoRef.current;
        if (video) video.currentTime = seconds;
      }
    },
    [videoRef]
  );

  const commitSeek = useCallback(
    (seconds: number, autoplay = playIntentRef.current) => {
      if (quality === "original") {
        const video = videoRef.current;
        if (!video) return;
        previewRef.current = null;
        setPreviewSeconds(null);
        video.currentTime = seconds;
        if (autoplay && video.paused) {
          video.play().catch(() => { setIsPlaying(false); });
        }
        return;
      }
      loadAt(seconds, autoplay);
    },
    [quality, loadAt, videoRef]
  );

  const skip = useCallback(
    (seconds: number) => {
      const base = previewRef.current ?? absoluteTimeRef.current;
      commitSeek(base + seconds);
    },
    [commitSeek]
  );

  const changeSpeed = useCallback(
    (rate: number) => {
      const video = videoRef.current;
      if (!video) return;
      video.playbackRate = rate;
      setPlaybackRate(rate);
    },
    [videoRef]
  );

  const scrubStart = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    video.pause();
  }, [videoRef]);

  const scrubTo = useCallback(
    (progressPercent: number) => {
      if (durationRef.current <= 0) return;
      previewAbsolute((progressPercent / 100) * durationRef.current);
    },
    [previewAbsolute]
  );

  const scrubEnd = useCallback(
    (progressPercent?: number) => {
      // Prefer the release value: iOS can fire pointerup before the final
      // change event has updated previewRef, which used to drop the seek.
      const target =
        progressPercent !== undefined && durationRef.current > 0
          ? (progressPercent / 100) * durationRef.current
          : previewRef.current;
      if (target === null) return;
      commitSeek(target);
    },
    [commitSeek]
  );

  return {
    isPlaying,
    isBuffering,
    playbackRate,
    duration,
    currentTime: displayTime,
    progress,
    bufferedProgress,
    error,
    compressedUnavailable,
    togglePlay,
    skip,
    changeSpeed,
    previewAbsolute,
    commitSeek,
    scrubStart,
    scrubEnd,
    scrubTo,
  };
}
