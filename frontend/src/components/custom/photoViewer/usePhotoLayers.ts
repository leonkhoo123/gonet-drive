import { useEffect, useState } from "react";

export type ImageLoadState = "loading" | "ready" | "failed";

interface LayerLoad {
  src: string;
  state: ImageLoadState;
}

interface UsePhotoLayersOptions {
  isOpen: boolean;
  thumbSrc: string;
  previewSrc: string;
  hdSrc: string;
}

const LOAD_SETTLE_TIMEOUT = 30_000;
export const PREVIEW_LOAD_DELAY_MS = 150;
export const HD_LOAD_DELAY_MS = 350;

function loadingLayer(src: string): LayerLoad {
  return { src, state: "loading" };
}

export function usePhotoLayers({
  isOpen,
  thumbSrc,
  previewSrc,
  hdSrc,
}: UsePhotoLayersOptions) {
  const [layerSources, setLayerSources] = useState({ thumbSrc, previewSrc, hdSrc });
  const [thumbLoad, setThumbLoad] = useState<LayerLoad>(() => loadingLayer(thumbSrc));
  const [previewLoad, setPreviewLoad] = useState<LayerLoad>(() => loadingLayer(previewSrc));
  const [originalLoad, setOriginalLoad] = useState<LayerLoad>(() => loadingLayer(hdSrc));

  if (
    layerSources.thumbSrc !== thumbSrc ||
    layerSources.previewSrc !== previewSrc ||
    layerSources.hdSrc !== hdSrc
  ) {
    setLayerSources({ thumbSrc, previewSrc, hdSrc });
    setThumbLoad(loadingLayer(thumbSrc));
    setPreviewLoad(loadingLayer(previewSrc));
    setOriginalLoad(loadingLayer(hdSrc));
  }

  const previewState: ImageLoadState = previewLoad.state;
  const originalState: ImageLoadState = originalLoad.state;
  const thumbError = thumbLoad.state === "failed";

  useEffect(() => {
    if (!isOpen) {
      setThumbLoad(loadingLayer(thumbSrc));
      setPreviewLoad(loadingLayer(previewSrc));
      setOriginalLoad(loadingLayer(hdSrc));
    }
  }, [isOpen, thumbSrc, previewSrc, hdSrc]);

  useEffect(() => {
    if (!isOpen || !previewSrc) return;
    let cancelled = false;
    let img: HTMLImageElement | null = null;
    setPreviewLoad(loadingLayer(previewSrc));
    const timer = setTimeout(() => {
      if (cancelled) return;
      const created = new Image();
      img = created;
      const onDone = () => {
        if (!cancelled) setPreviewLoad({ src: previewSrc, state: "ready" });
      };
      const onFail = () => {
        if (!cancelled) setPreviewLoad({ src: previewSrc, state: "failed" });
      };
      created.onload = onDone;
      created.onerror = onFail;
      created.src = previewSrc;
      if (created.complete) {
        if (created.naturalWidth > 0) onDone();
        else onFail();
      }
    }, PREVIEW_LOAD_DELAY_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      if (img) {
        img.onload = null;
        img.onerror = null;
        img.src = "";
      }
    };
  }, [isOpen, previewSrc]);

  useEffect(() => {
    if (!isOpen || !hdSrc) return;
    let cancelled = false;
    let img: HTMLImageElement | null = null;
    setOriginalLoad(loadingLayer(hdSrc));
    const timer = setTimeout(() => {
      if (cancelled) return;
      const created = new Image();
      img = created;
      const onDone = () => {
        if (!cancelled) setOriginalLoad({ src: hdSrc, state: "ready" });
      };
      const onFail = () => {
        if (!cancelled) setOriginalLoad({ src: hdSrc, state: "failed" });
      };
      created.onload = onDone;
      created.onerror = onFail;
      created.src = hdSrc;
      if (created.complete) {
        if (created.naturalWidth > 0) onDone();
        else onFail();
      }
    }, HD_LOAD_DELAY_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      if (img) {
        img.onload = null;
        img.onerror = null;
        img.src = "";
      }
    };
  }, [isOpen, hdSrc]);

  useEffect(() => {
    if (!isOpen) return;
    const timer = setTimeout(() => {
      setThumbLoad((prev) =>
        prev.src === thumbSrc && prev.state === "loading" ? { ...prev, state: "failed" } : prev
      );
      setPreviewLoad((prev) =>
        prev.src === previewSrc && prev.state === "loading" ? { ...prev, state: "failed" } : prev
      );
      setOriginalLoad((prev) =>
        prev.src === hdSrc && prev.state === "loading" ? { ...prev, state: "failed" } : prev
      );
    }, LOAD_SETTLE_TIMEOUT);
    return () => {
      clearTimeout(timer);
    };
  }, [isOpen, thumbSrc, previewSrc, hdSrc]);

  const displayedSrc =
    originalState === "ready" ? hdSrc : previewState === "ready" ? previewSrc : thumbSrc;
  const anyImageReady = previewState === "ready" || originalState === "ready";
  const allSourcesFailed = previewState === "failed" && originalState === "failed";

  const handleDisplayedLoad = () => {
    if (displayedSrc === thumbSrc) setThumbLoad({ src: thumbSrc, state: "ready" });
  };

  const handleDisplayedError = () => {
    if (displayedSrc === thumbSrc) setThumbLoad({ src: thumbSrc, state: "failed" });
  };

  return {
    thumbError,
    anyImageReady,
    allSourcesFailed,
    displayedSrc,
    handleDisplayedLoad,
    handleDisplayedError,
  };
}
