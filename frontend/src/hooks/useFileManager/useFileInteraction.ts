import { useCallback, useEffect, useRef, useState } from "react";
import type { FileInterface } from "@/api/api-file";

export type InputModality = "mouse" | "touch" | "pen" | "keyboard";

interface UseFileInteractionProps {
  onFileClick: (
    fileInfo: FileInterface,
    index: number,
    event: React.MouseEvent,
    modality: InputModality,
  ) => void;
  onFileDoubleClick: (fileInfo: FileInterface) => void;
  onFileContextMenu: (fileInfo: FileInterface, index: number) => void;
  selectedItems: Set<string>;
  isSelectionMode?: boolean;
  onLongPressPreview?: (file: FileInterface, index: number) => void;
}

const LONG_PRESS_MS = 500;
const SUPPRESS_CLICK_WINDOW_MS = 400;

export function useFileInteraction({
  onFileClick,
  onFileDoubleClick,
  onFileContextMenu,
  selectedItems,
  isSelectionMode = false,
  onLongPressPreview,
}: UseFileInteractionProps) {
  const longPressTimer = useRef<number | null>(null);
  const modalityRef = useRef<InputModality>("mouse");
  const suppressNextClickRef = useRef(false);
  const suppressClickUntilRef = useRef(0);
  const [transitioningFolder, setTransitioningFolder] = useState<string | null>(null);

  const clearLongPressTimer = useCallback(() => {
    if (longPressTimer.current !== null) {
      window.clearTimeout(longPressTimer.current);
      longPressTimer.current = null;
    }
  }, []);

  const clearClickSuppression = useCallback(() => {
    suppressNextClickRef.current = false;
    suppressClickUntilRef.current = 0;
  }, []);

  // Keep the suppression window open while a long-press gesture is still
  // ending; synthetic clicks arrive just after pointerup/touchend.
  const refreshClickSuppression = useCallback(() => {
    if (suppressNextClickRef.current) {
      suppressClickUntilRef.current = Date.now() + SUPPRESS_CLICK_WINDOW_MS;
    }
  }, []);

  const cancelLongPress = useCallback(() => {
    clearLongPressTimer();
  }, [clearLongPressTimer]);

  const finishLongPressGesture = useCallback(() => {
    clearLongPressTimer();
    refreshClickSuppression();
  }, [clearLongPressTimer, refreshClickSuppression]);

  const armLongPress = useCallback((
    file: FileInterface,
    index: number,
    modality: "touch" | "pen",
  ) => {
    modalityRef.current = modality;
    clearClickSuppression();
    clearLongPressTimer();
    // Long press selects the item and enters selection mode, or previews media
    // when already in selection mode. It never synthesizes a context-menu event.
    longPressTimer.current = window.setTimeout(() => {
      longPressTimer.current = null;
      suppressNextClickRef.current = true;
      suppressClickUntilRef.current = Date.now() + SUPPRESS_CLICK_WINDOW_MS;
      if ("vibrate" in navigator) {
        navigator.vibrate([15]);
      }
      // In selection mode: show long-press preview instead of resetting selection.
      // This also applies to More > Select mode before the first item is selected.
      if ((isSelectionMode || selectedItems.size > 0) && onLongPressPreview) {
        onLongPressPreview(file, index);
        return;
      }
      onFileContextMenu(file, index);
    }, LONG_PRESS_MS);
  }, [
    clearClickSuppression,
    clearLongPressTimer,
    isSelectionMode,
    onFileContextMenu,
    onLongPressPreview,
    selectedItems.size,
  ]);

  // Track real input modality globally so layouts never infer it from device/width.
  useEffect(() => {
    const handlePointerDown = (event: PointerEvent) => {
      if (event.pointerType === "touch") {
        modalityRef.current = "touch";
      } else if (event.pointerType === "pen") {
        modalityRef.current = "pen";
      } else {
        modalityRef.current = "mouse";
      }
      // A new gesture invalidates any unmatched synthetic-click suppression.
      clearClickSuppression();
    };
    const handleWindowTouchStart = () => {
      modalityRef.current = "touch";
      clearClickSuppression();
    };
    const handleKeyDown = () => {
      modalityRef.current = "keyboard";
      clearClickSuppression();
    };
    const handlePointerUp = () => {
      finishLongPressGesture();
    };
    const handlePointerCancel = (event: PointerEvent) => {
      // Touch presses are cancelled by the element's touch handlers (as before).
      // Browsers also cancel the pointer stream when their native long-press
      // gesture takes over; only pen cancellations should end our timer here.
      if (event.pointerType === "pen") {
        finishLongPressGesture();
      }
    };
    const handlePointerMove = (event: PointerEvent) => {
      // Touch movement is handled by the element's touchmove handler. Only pen
      // needs pointermove because it does not reliably emit touch events.
      if (event.pointerType === "pen") {
        cancelLongPress();
      }
    };
    const handleScroll = () => {
      cancelLongPress();
    };

    window.addEventListener("pointerdown", handlePointerDown, true);
    window.addEventListener("touchstart", handleWindowTouchStart, { capture: true, passive: true });
    window.addEventListener("keydown", handleKeyDown, true);
    window.addEventListener("pointerup", handlePointerUp, true);
    window.addEventListener("pointercancel", handlePointerCancel, true);
    window.addEventListener("pointermove", handlePointerMove, { capture: true, passive: true });
    window.addEventListener("scroll", handleScroll, { capture: true, passive: true });
    return () => {
      window.removeEventListener("pointerdown", handlePointerDown, true);
      window.removeEventListener("touchstart", handleWindowTouchStart, true);
      window.removeEventListener("keydown", handleKeyDown, true);
      window.removeEventListener("pointerup", handlePointerUp, true);
      window.removeEventListener("pointercancel", handlePointerCancel, true);
      window.removeEventListener("pointermove", handlePointerMove, true);
      window.removeEventListener("scroll", handleScroll, true);
      clearLongPressTimer();
      clearClickSuppression();
    };
  }, [
    cancelLongPress,
    clearClickSuppression,
    clearLongPressTimer,
    finishLongPressGesture,
  ]);

  const handleTouchStart = useCallback((file: FileInterface, index: number) => {
    armLongPress(file, index, "touch");
  }, [armLongPress]);

  const handleTouchEnd = useCallback(() => {
    finishLongPressGesture();
  }, [finishLongPressGesture]);

  const handleTouchMove = useCallback(() => {
    // If the user scrolls or moves their finger, cancel the long press
    cancelLongPress();
  }, [cancelLongPress]);

  const handleItemClick = useCallback((file: FileInterface, index: number, e: React.MouseEvent) => {
    const modality = modalityRef.current;

    // Suppress the synthetic click browsers emit after a touch/pen long press.
    if (suppressNextClickRef.current) {
      const withinWindow = Date.now() <= suppressClickUntilRef.current;
      const isNonMouseActivation = modality === "touch" || modality === "pen";
      clearClickSuppression();
      if (withinWindow && isNonMouseActivation) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
    }

    if (modality === "mouse") {
      onFileClick(file, index, e, "mouse");
      return;
    }

    // Keyboard activation and taps in selection mode act immediately.
    if (modality === "keyboard" || isSelectionMode || selectedItems.size > 0) {
      onFileClick(file, index, e, modality);
      return;
    }

    // Touch/pen tap opens an item with the existing transition animation.
    setTransitioningFolder(file.name);
    e.stopPropagation();
    e.preventDefault();

    const safeEvent = {
      stopPropagation: () => { /* intentionally empty */ },
      preventDefault: () => { /* intentionally empty */ },
      shiftKey: e.shiftKey,
      ctrlKey: e.ctrlKey,
      metaKey: e.metaKey,
    } as unknown as React.MouseEvent;

    window.setTimeout(() => {
      onFileClick(file, index, safeEvent, modality);
      if (file.type !== "dir") {
        window.setTimeout(() => {
          setTransitioningFolder((prev) => prev === file.name ? null : prev);
        }, 500);
      }
    }, 75);
  }, [clearClickSuppression, onFileClick, selectedItems.size, isSelectionMode]);

  const handleItemDoubleClick = useCallback((file: FileInterface) => {
    // Double-click only opens for mouse; touch/pen double taps must not navigate twice.
    if (modalityRef.current !== "mouse") return;

    setTransitioningFolder(file.name);
    window.setTimeout(() => {
      onFileDoubleClick(file);
      if (file.type !== "dir") {
        window.setTimeout(() => {
          setTransitioningFolder((prev) => prev === file.name ? null : prev);
        }, 500);
      }
    }, 75);
  }, [onFileDoubleClick]);

  const handleContextMenu = useCallback((event: React.MouseEvent) => {
    // Touch/pen context menus are suppressed; keyboard context-menu keys and
    // mouse right-click remain accessible.
    if (modalityRef.current === "touch" || modalityRef.current === "pen") {
      event.preventDefault();
      event.stopPropagation();
    }
  }, []);

  // Prevent Radix ContextMenuTrigger from opening its own touch/pen long-press
  // menu; touch/pen long-press selection is owned by this hook.
  const handlePointerDown = useCallback((
    event: React.PointerEvent,
    file?: FileInterface,
    index?: number,
  ) => {
    const pointerType: string | undefined = event.pointerType;
    if (pointerType === "touch") {
      modalityRef.current = "touch";
    } else if (pointerType === "pen") {
      modalityRef.current = "pen";
    } else if (pointerType === "mouse") {
      modalityRef.current = "mouse";
    }
    const isNonMousePointer =
      pointerType === "touch" ||
      pointerType === "pen" ||
      (!pointerType && modalityRef.current !== "mouse");
    if (isNonMousePointer) {
      event.stopPropagation();
    }
    if ((pointerType === "touch" || pointerType === "pen") && file && typeof index === "number") {
      armLongPress(file, index, pointerType);
    }
  }, [armLongPress]);

  return {
    handleTouchStart,
    handleTouchEnd,
    handleTouchMove,
    handleItemClick,
    handleItemDoubleClick,
    handleContextMenu,
    handlePointerDown,
    transitioningFolder,
    setTransitioningFolder,
  };
}
