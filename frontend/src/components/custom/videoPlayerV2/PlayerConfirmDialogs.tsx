import { memo } from "react";
import { ConfirmDialog } from "./ConfirmDialog";

/** Terminal save staged by Done: rename/rotation captured at press time. */
export interface PendingCommit {
  newName: string;
  rotation: number;
}

interface PlayerConfirmDialogsProps {
  discardAction: (() => void) | null;
  onDiscardConfirm: () => void;
  onDiscardCancel: () => void;
  pendingRevert: boolean;
  onRevertConfirm: () => void;
  onRevertCancel: () => void;
  pendingCommit: PendingCommit | null;
  onCommitConfirm: () => void;
  onCommitCancel: () => void;
}

/**
 * The player's three stacked confirmation dialogs: discard edits, revert edits
 * and the terminal Done commit. Memoized so playback ticks do not re-render
 * dialogs that are closed.
 */
export const PlayerConfirmDialogs = memo(function PlayerConfirmDialogs({
  discardAction,
  onDiscardConfirm,
  onDiscardCancel,
  pendingRevert,
  onRevertConfirm,
  onRevertCancel,
  pendingCommit,
  onCommitConfirm,
  onCommitCancel,
}: PlayerConfirmDialogsProps) {
  return (
    <>
      {/* DISCARD-EDITS CONFIRM (player-styled, on top of the editor) */}
      {discardAction && (
        <ConfirmDialog
          title="Discard event changes?"
          description="Your edits to the events have not been saved and will be lost."
          confirmLabel="Discard"
          destructive
          onConfirm={onDiscardConfirm}
          onCancel={onDiscardCancel}
        />
      )}

      {/* REVERT CONFIRM (edit mode): discard every edit back to the events
          loaded from the embedded tag / sidecar. */}
      {pendingRevert && (
        <ConfirmDialog
          title="Revert event changes?"
          description="All event edits will be discarded and restored to the state loaded from the video."
          confirmLabel="Revert"
          destructive
          onConfirm={onRevertConfirm}
          onCancel={onRevertCancel}
        />
      )}

      {/* DONE CONFIRM (edit mode): save + optional rename, then close the player.
          A rename makes it terminal (rotate + move into done/), so the copy and
          the commit differ from a plain in-place event save. */}
      {pendingCommit && (
        <ConfirmDialog
          title={
            pendingCommit.newName
              ? "Save events, rotate and move to Done?"
              : "Save event changes?"
          }
          description={
            pendingCommit.newName
              ? "The events will be modified and embedded, the video rotated if set, and the file moved into the done folder."
              : "The events will be modified and embedded in the video."
          }
          confirmLabel={pendingCommit.newName ? "Save & Done" : "Save"}
          onConfirm={onCommitConfirm}
          onCancel={onCommitCancel}
        />
      )}
    </>
  );
});
