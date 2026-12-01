import { useCallback, useEffect, useRef } from "react";
import { stepPlaybackRate } from "@/utils/videoSpeed";

interface UseVideoKeyboardParams {
  /** When true the rename dialog is open and transport keys are ignored. */
  showRenameModal: boolean;
  onTogglePlay: () => void;
  onSkip: (seconds: number) => void;
  onNextEvent: () => void;
  onPrevEvent: () => void;
  /**
   * Close the player (or cancel the rename dialog when it is open). Escape
   * calls this instead of walking browser history, so the modal's own
   * `useDialogHistory` entry is popped exactly once.
   */
  onEscape: () => void;
  /**
   * Current playback rate. When `onChangeSpeed` is also provided, `<` / `,`
   * step the speed down and `>` / `.` step it up.
   */
  playbackRate?: number;
  /** Change the playback rate; enables the `<` / `>` speed shortcuts. */
  onChangeSpeed?: (rate: number) => void;
  /**
   * Highlight-editor shortcuts, present only while the editor is open:
   * `[` sets the selected event's start to the playhead, `]` its end, and
   * Delete/Backspace removes it.
   */
  eventEditor?: {
    onSetIn: () => void;
    onSetOut: () => void;
    onDelete: () => void;
  };
}

/**
 * Document-level keyboard shortcuts:
 * - ArrowLeft/Right skip ∓1s; +Shift skips ∓3s
 * - Ctrl+ArrowLeft/Right jump to the previous/next detected event
 * - Space toggles play/pause
 * - `<` / `,` lower and `>` / `.` raise the playback speed (when a speed handler is given)
 * - Escape closes the player (or cancels the rename dialog when it is open).
 *   Enter is intentionally left alone: inside the rename dialog it adds a name
 *   segment, handled by the dialog itself.
 */
export function useVideoKeyboard({
  showRenameModal,
  onTogglePlay,
  onSkip,
  onNextEvent,
  onPrevEvent,
  onEscape,
  playbackRate,
  onChangeSpeed,
  eventEditor,
}: UseVideoKeyboardParams) {
  const handleKeyPress = useCallback(
    (event: KeyboardEvent) => {
      // The key property returns the character pressed
      const key: string = event.key;
      // shiftKey property is a boolean indicating if Shift was held
      const isShift: boolean = event.shiftKey;
      // Ctrl (or Cmd on macOS) is the event-navigation modifier.
      const isCtrl: boolean = event.ctrlKey || event.metaKey;

      switch (key) {
        case "ArrowLeft":
          if (showRenameModal) {
            return; //dont do anything in rename
          }
          if (isCtrl) {
            onPrevEvent();
          } else if (isShift) {
            onSkip(-3);
          } else {
            onSkip(-1);
          }
          break;

        case "ArrowRight":
          if (showRenameModal) {
            return; //dont do anything in rename
          }
          if (isCtrl) {
            onNextEvent();
          } else if (isShift) {
            onSkip(3);
          } else {
            onSkip(1);
          }
          break;

        case " ": // Spacebar
          if (showRenameModal) {
            return; //dont do anything in rename
          }
          onTogglePlay();
          break;

        // `<` / `,` → slower; the unshifted comma means no Shift is required.
        case "<":
        case ",":
          if (showRenameModal) {
            return;
          }
          if (!onChangeSpeed) {
            return;
          }
          onChangeSpeed(stepPlaybackRate(playbackRate ?? 1, -1));
          break;

        // `>` / `.` → faster; the unshifted period means no Shift is required.
        case ">":
        case ".":
          if (showRenameModal) {
            return;
          }
          if (!onChangeSpeed) {
            return;
          }
          onChangeSpeed(stepPlaybackRate(playbackRate ?? 1, 1));
          break;

        // `[` / `]` set the selected event's start / end to the playhead.
        case "[":
          if (showRenameModal || !eventEditor) return;
          eventEditor.onSetIn();
          break;

        case "]":
          if (showRenameModal || !eventEditor) return;
          eventEditor.onSetOut();
          break;

        // Remove the selected event. Backspace is included because it is the
        // muscle-memory "delete" on Mac, and preventDefault stops its browser
        // history-back behaviour.
        case "Delete":
        case "Backspace":
          if (showRenameModal || !eventEditor) return;
          eventEditor.onDelete();
          event.preventDefault();
          break;

        case "Escape":
          onEscape();
          break;
        default:
          // Ignore other keys
          return;
      }

      // Prevent default browser actions for navigation/scrolling keys when not editing name
      if (
        !showRenameModal &&
        (key === "ArrowLeft" || key === "ArrowRight" || key === " ")
      ) {
        event.preventDefault();
      }
    },
    [
      showRenameModal,
      onTogglePlay,
      onSkip,
      onNextEvent,
      onPrevEvent,
      onEscape,
      playbackRate,
      onChangeSpeed,
      eventEditor,
    ]
  );

  // Keep the latest handler in a ref so the document listener is registered
  // once and never re-bound on every render / playhead tick.
  const handlerRef = useRef(handleKeyPress);
  handlerRef.current = handleKeyPress;

  useEffect(() => {
    const listener = (event: Event) => {
      handlerRef.current(event as KeyboardEvent);
    };
    document.addEventListener("keydown", listener);
    return () => {
      document.removeEventListener("keydown", listener);
    };
  }, []);
}
