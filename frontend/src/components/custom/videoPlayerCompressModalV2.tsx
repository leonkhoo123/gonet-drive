import { useState, useRef, useEffect, useCallback, useMemo } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { useDialogHistory } from "@/hooks/useDialogHistory";
import { useForceDarkStatusBar } from "@/hooks/useForceDarkStatusBar";
import { useVideoEventEditor } from "@/hooks/useVideoPlayerV2/useVideoEventEditor";
import { useVideoPlaybackController } from "@/hooks/useVideoPlayerV2/useVideoPlaybackController";
import { useVideoQualityPreference } from "@/hooks/useVideoPlayerV2/useVideoQualityPreference";
import { useLongPressSpeed } from "@/hooks/useVideoPlayerV2/useLongPressSpeed";
import { useVideoControlsVisibility } from "@/hooks/useVideoPlayerV2/useVideoControlsVisibility";
import { useVideoRename } from "@/hooks/useVideoPlayerV2/useVideoRename";
import { useVideoKeyboard } from "@/hooks/useVideoPlayerV2/useVideoKeyboard";
import { useVideoAutoPlay } from "@/hooks/useVideoPlayerV2/useVideoAutoPlay";
import type { FileInterface } from "@/api/api-file";
import type { VideoPlayerModalProps } from "./videoPlayerV2/types";
import { VideoSurface } from "./videoPlayerV2/VideoSurface";
import { VideoTimeDisplay } from "./videoPlayerV2/VideoTimeDisplay";
import { VideoProgressBar } from "./videoPlayerV2/VideoProgressBar";
import { VideoControls } from "./videoPlayerV2/VideoControls";
import { VideoRenameDialog } from "./videoPlayerV2/VideoRenameDialog";
import { EventEditorBar } from "./videoPlayerV2/EventEditorBar";
import { EventEditToolbar } from "./videoPlayerV2/EventEditToolbar";
import { EventInspector } from "./videoPlayerV2/EventInspector";
import {
  PlayerConfirmDialogs,
  type PendingCommit,
} from "./videoPlayerV2/PlayerConfirmDialogs";

/**
 * POC compressed video player.
 *
 * Same visual shell as VideoPlayerModalV2, but the quality selector routes
 * playback through a unified controller (useVideoPlaybackController):
 * `original` streams the raw file with native seeking, while 480/720/1080 use
 * the on-the-fly transcode endpoint and a JS virtual timeline.
 */
const VideoPlayerCompressModalV2 = ({
  file,
  isOpen,
  onClose,
  videoFiles = [],
  onSelectVideo,
  onVideoMutation,
}: VideoPlayerModalProps) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  // Start at the quality chosen earlier in this tab/PWA session; falls back to
  // original on a fresh session. The user drops to 480/720/1080 if bandwidth bites.
  const { quality, selectQuality, forceQuality } = useVideoQualityPreference();

  /* -------------------- playback (native or virtual timeline) -------------------- */
  const {
    isPlaying,
    isBuffering,
    playbackRate,
    progress,
    bufferedProgress,
    duration,
    currentTime,
    error,
    compressedUnavailable,
    togglePlay,
    skip,
    changeSpeed,
    commitSeek,
    scrubStart,
    scrubEnd,
    scrubTo,
  } = useVideoPlaybackController(videoRef, file.url, file.path, isOpen, quality);

  /* -------------------- highlights (markers + editor) -------------------- */
  const editor = useVideoEventEditor({
    isOpen,
    filePath: file.path,
    fileName: file.name,
    duration,
    currentTime,
  });
  const {
    isEditing,
    isDirty,
    cancel,
    select,
    enter,
    revert,
    setEdgeToPlayhead,
    deleteSelected,
    save: saveEvents,
  } = editor;

  // Pending action to run once the user confirms discarding unsaved highlights.
  const [discardAction, setDiscardAction] = useState<(() => void) | null>(null);
  // Pending terminal save: null when no Done confirmation is open. Captures the
  // rename/rotation at press time so the dialog copy stays stable.
  const [pendingCommit, setPendingCommit] = useState<PendingCommit | null>(null);
  // Revert confirmation (discard all event edits back to the loaded state).
  const [pendingRevert, setPendingRevert] = useState(false);

  const requestDiscard = useCallback(
    (action: () => void) => {
      if (!isDirty) {
        action();
        return;
      }
      setDiscardAction(() => action);
    },
    [isDirty],
  );

  /* -------------------- control overlay -------------------- */
  const {
    showControls,
    setShowControls,
    clearHideTimer,
    startHideTimer,
    handlePressStart,
    handlePressEnd,
    handleHoverStart,
    handleHoverEnd,
  } = useVideoControlsVisibility(isOpen, isPlaying, isEditing);

  /* -------------------- rename / flags -------------------- */
  const {
    newName,
    isNewName,
    disqualified,
    showRenameModal,
    tempName,
    setTempName,
    handleRenameSave,
    handleRenameDefault,
    handleRenameCancel,
    openRenameModal,
    handleDisqualified,
    resetRename,
  } = useVideoRename(file.name);

  /* -------------------- rotation -------------------- */
  const [rotation, setRotation] = useState(0);
  const [isRotation, setisRotation] = useState(false);

  /* -------------------- auto-play -------------------- */
  const handleSelectVideo = useCallback(
    (next: FileInterface) => {
      onSelectVideo?.(next);
    },
    [onSelectVideo]
  );

  const hasUnsavedMarks =
    disqualified ||
    isNewName ||
    rotation !== 0 ||
    showRenameModal ||
    isEditing;

  const {
    mode: autoPlayMode,
    cycleMode: cycleAutoPlayMode,
    hasNext,
    shuffleRemaining,
  } = useVideoAutoPlay({
    isOpen,
    videoRef,
    filePath: file.path,
    videoFiles,
    onSelectVideo: handleSelectVideo,
    holdAdvance: hasUnsavedMarks,
  });

  // Switching clips (auto-play) must start the next one from a clean slate.
  useEffect(() => {
    setRotation(0);
    setisRotation(false);
    resetRename();
  }, [file.path, resetRename]);

  useForceDarkStatusBar(isOpen);

  /* -------------------- graceful fallback to original -------------------- */
  /* The compressed stream could not start: either the server is already
   * transcoding at capacity (busy) or ffmpeg failed. Original playback uses the
   * Range endpoint and needs no ffmpeg, so degrade instead of showing a dead
   * player. This is an error fallback, not a user choice, so it deliberately
   * does not overwrite the remembered quality: the next clip retries it.
   */
  useEffect(() => {
    if (!compressedUnavailable || quality === "original") return;
    toast.warning(
      compressedUnavailable === "busy"
        ? "Transcoding server is busy — switched to Original quality."
        : "Compressed playback unavailable — switched to Original quality."
    );
    forceQuality("original");
  }, [compressedUnavailable, quality, forceQuality]);

  /* -------------------- press and hold for 2x speed -------------------- */
  const {
    isBurst,
    wasLongPress,
    handleTouchStart,
    handleTouchMove,
    handleTouchEnd,
  } = useLongPressSpeed({ videoRef, baseRate: playbackRate });

  /* =====================================================
     VIDEO TAP BEHAVIOR
     ===================================================== */

  const handleVideoTap = useCallback(() => {
    if (wasLongPress.current) return;
    // The editor owns the timeline; a tap must not hide the pinned controls.
    // It does, however, drop the current event selection (and hide the
    // inspector), matching the "tap empty space to deselect" convention.
    if (isEditing) {
      select(null);
      return;
    }

    if (showControls) {
      clearHideTimer();
      setShowControls(false);
    } else {
      setShowControls(true);
      startHideTimer();
    }
  }, [isEditing, select, showControls, clearHideTimer, setShowControls, startHideTimer, wasLongPress]);

  /* =====================================================
     ACTIONS
     ===================================================== */

  // Navigation follows the live draft while editing so the Evt buttons land on
  // the events as you just edited them, not the saved/loaded positions.
  const navEvents = isEditing ? editor.draft : editor.events;

  // The playhead changes on every tick; keep it in a ref so the navigation
  // callbacks do not change identity (and re-bind the key listener) each tick.
  const playheadRef = useRef(currentTime);
  playheadRef.current = currentTime;

  /** Jump to the next event start after the playhead. */
  const nextEvent = useCallback(() => {
    const next = navEvents.find(([start]) => start > playheadRef.current + 0.05);
    if (next) commitSeek(next[0]);
  }, [navEvents, commitSeek]);

  /** Jump to the previous event start before the playhead. */
  const prevEvent = useCallback(() => {
    let candidate: number | null = null;
    for (const [start] of navEvents) {
      if (start < playheadRef.current - 0.05) candidate = start;
      else break;
    }
    if (candidate !== null) commitSeek(candidate);
  }, [navEvents, commitSeek]);

  const handleRotation = useCallback(() => {
    const currRotation = (rotation + 90) % 360;
    setRotation(currRotation);
    setisRotation(true);
    if (currRotation === 0) {
      setisRotation(false);
    }
  }, [rotation]);

  /**
   * Done in edit mode is terminal: it always confirms, then saves and closes the
   * player so the browser drops its (now rewritten) media cache. The copy and
   * the commit differ when a rename is staged; rotation only rides along with a
   * rename (no rename, no rotate).
   */
  const requestCommit = useCallback(() => {
    // Nothing to save or apply: skip the confirmation and just leave the editor
    // (rotation alone is discarded without a rename).
    if (!isDirty && !isNewName) {
      cancel();
      return;
    }
    setPendingCommit({
      newName: isNewName ? newName : "",
      rotation: isNewName ? rotation : 0,
    });
  }, [isDirty, cancel, isNewName, newName, rotation]);

  const runCommit = useCallback(async () => {
    const action = pendingCommit;
    if (!action) return;
    setPendingCommit(null);
    const ok = await saveEvents({
      newName: action.newName || undefined,
      rotation: action.rotation,
    });
    if (!ok) return;
    // Close first so the player disappears immediately; the host refresh then
    // runs against the now-current folder (rename has already moved the file).
    onClose(false, file.path, false, "", 0);
    await onVideoMutation?.();
  }, [pendingCommit, saveEvents, onVideoMutation, onClose, file.path]);

  /** Drop the review-box marks (staged rename and rotation). */
  const resetReviewMarks = useCallback(() => {
    handleRenameDefault();
    setRotation(0);
    setisRotation(false);
  }, [handleRenameDefault]);

  /**
   * Leave the editor, confirming first when the event draft changed, and clear
   * the staged rename/rotation so exiting discards the whole review session.
   */
  const exitEditor = useCallback(() => {
    requestDiscard(() => {
      cancel();
      resetReviewMarks();
    });
  }, [requestDiscard, cancel, resetReviewMarks]);

  /** Close/exit from the right-hand control column. */
  const handleClose = useCallback(() => {
    // While editing, the close action exits the editor first.
    if (isEditing) {
      exitEditor();
      return;
    }
    onClose(disqualified, file.path, isNewName, newName, rotation);
  }, [
    isEditing,
    exitEditor,
    onClose,
    disqualified,
    file.path,
    isNewName,
    newName,
    rotation,
  ]);

  /** Toggle the event editor from the actions flyout. */
  const handleEditEvents = useCallback(() => {
    if (isEditing) {
      exitEditor();
    } else {
      // Entering the editor pauses playback so the playhead is stable
      // while you line up event edges.
      if (isPlaying) togglePlay();
      enter();
    }
  }, [isEditing, exitEditor, isPlaying, togglePlay, enter]);

  /** Open the revert-to-loaded confirmation. */
  const handleRevert = useCallback(() => {
    setPendingRevert(true);
  }, []);

  /* -------------------- confirmation dialog handlers -------------------- */
  const handleDiscardConfirm = useCallback(() => {
    const action = discardAction;
    setDiscardAction(null);
    action?.();
  }, [discardAction]);
  const handleDiscardCancel = useCallback(() => {
    setDiscardAction(null);
  }, []);
  const handleRevertConfirm = useCallback(() => {
    setPendingRevert(false);
    revert();
  }, [revert]);
  const handleRevertCancel = useCallback(() => {
    setPendingRevert(false);
  }, []);
  const handleCommitConfirm = useCallback(() => {
    void runCommit();
  }, [runCommit]);
  const handleCommitCancel = useCallback(() => {
    setPendingCommit(null);
  }, []);

  /* =====================================================
     BACK BUTTON
     ===================================================== */
  const handleDismiss = useCallback((): void => {
    if (showRenameModal) {
      handleRenameCancel();
      return;
    }
    // An open discard dialog swallows Back: it just cancels the dialog.
    if (discardAction) {
      setDiscardAction(null);
      return;
    }
    // An open Done confirmation swallows Back too.
    if (pendingCommit) {
      setPendingCommit(null);
      return;
    }
    // Revert confirmation swallows Back.
    if (pendingRevert) {
      setPendingRevert(false);
      return;
    }
    // Back mirrors the editor's Cancel: leave the editor, confirming first when
    // the draft differs from the saved highlights, rather than closing the player.
    if (isEditing) {
      exitEditor();
      return;
    }
    onClose(false, file.path, false, newName, 0);
  }, [
    showRenameModal,
    discardAction,
    pendingCommit,
    pendingRevert,
    isEditing,
    file.path,
    newName,
    handleRenameCancel,
    exitEditor,
    onClose,
  ]);

  useDialogHistory(isOpen, handleDismiss);

  /* =====================================================
     KEYBOARD LISTENER
     ===================================================== */

  // Stable identity so the document keydown listener is not re-bound on every
  // playhead update.
  const eventEditorShortcuts = useMemo(
    () =>
      isEditing && !discardAction
        ? {
            onSetIn: () => { setEdgeToPlayhead("start"); },
            onSetOut: () => { setEdgeToPlayhead("end"); },
            onDelete: deleteSelected,
          }
        : undefined,
    [isEditing, discardAction, setEdgeToPlayhead, deleteSelected]
  );

  useVideoKeyboard({
    showRenameModal,
    onTogglePlay: togglePlay,
    onSkip: skip,
    onNextEvent: nextEvent,
    onPrevEvent: prevEvent,
    onEscape: handleDismiss,
    // `<`/`,` and `>`/`.` step the playback speed in the compress player.
    playbackRate,
    onChangeSpeed: changeSpeed,
    eventEditor: eventEditorShortcuts,
  });

  /* =====================================================
     RENDER
     ===================================================== */

  if (!isOpen) return null;

  return (
    <div
      role="dialog" aria-modal="true"
      className="fixed inset-0 bg-black z-[100] select-none [-webkit-touch-callout:none]"
      onContextMenu={(e) => {
        // Disable the native menu for desktop right-click and mobile long press.
        e.preventDefault();
      }}
    >
      {/* VIDEO AREA */}
      <VideoSurface
        videoRef={videoRef}
        rotation={rotation}
        onTap={handleVideoTap}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
      />

      {/* 2x SPEED BURST INDICATOR (while press-and-hold is active) */}
      {isBurst && (
        <div className="absolute top-12 left-1/2 -translate-x-1/2 z-20 pointer-events-none rounded-full bg-black/60 px-4 py-2 text-lg font-bold tracking-wider text-white">
          2× ▶▶
        </div>
      )}

      {/* CUSTOM SPEED INDICATOR (persistent while the rate is not 1×) */}
      {!isBurst && playbackRate !== 1 && (
        <div className="absolute top-12 left-1/2 -translate-x-1/2 z-20 pointer-events-none rounded-full bg-black/60 px-4 py-2 text-lg font-bold tracking-wider text-white">
          {playbackRate}× {playbackRate > 1 ? "▶▶" : "▶"}
        </div>
      )}

      {/* COMPRESSION STATUS + EVENT METADATA SOURCE */}
      <div className="absolute top-3 left-3 z-20 pointer-events-none flex items-center gap-1">
        <span className="rounded bg-black/50 px-2 py-1 text-xs font-semibold text-white/80">
          {quality === "original" ? "Original" : `${String(quality)}p`} ·{" "}
          {quality === "original" ? "Direct" : "Compressed"}
        </span>
        {editor.metadataSource && (
          <span className="rounded bg-black/50 px-2 py-1 text-xs font-semibold text-white/80">
            Events: {editor.metadataSource === "embedded" ? "embed" : "sidecar"}
          </span>
        )}
      </div>

      {error && (
        <div className="absolute top-3 left-1/2 -translate-x-1/2 z-20 rounded bg-black/70 px-3 py-1 text-sm text-red-400">
          {error}
        </div>
      )}

      {/* LOADING SPINNER — shown while a quality switch / seek reloads */}
      {isBuffering && !error && (
        <div className="absolute inset-0 z-20 flex items-center justify-center pointer-events-none">
          <Loader2 className="h-10 w-10 animate-spin text-white/80" />
        </div>
      )}

      {/* BOTTOM BACKGROUND FOR VISIBILITY */}
      <div
        className={`absolute bottom-0 left-0 w-full transition-all duration-300 pointer-events-none bg-black/60 ${
          showControls ? "h-12 opacity-100" : "h-0 opacity-0"
        }`}
      />

      {/* --- Time Display --- */}
      <VideoTimeDisplay
        currentTime={currentTime}
        duration={duration}
        disqualified={disqualified}
        isNewName={isNewName}
        newName={newName}
        fileName={file.name}
        isRotation={isRotation}
        rotation={rotation}
      />

      {/* TIMELINE — the editor bar replaces the scrub bar while editing */}
      {isEditing ? (
        <EventEditorBar
          events={editor.draft}
          duration={duration}
          currentTime={currentTime}
          selectedIndex={editor.selectedIndex}
          onSelect={select}
          onSeek={commitSeek}
          onBeginChange={editor.beginChange}
          onPreviewChange={editor.previewChange}
          onEndChange={editor.endChange}
        />
      ) : (
        <VideoProgressBar
          showControls={showControls}
          bufferedProgress={bufferedProgress}
          progress={progress}
          duration={duration}
          currentTime={currentTime}
          events={editor.events}
          onScrubStart={scrubStart}
          onScrubEnd={scrubEnd}
          onScrub={scrubTo}
          onHoverStart={handleHoverStart}
          onHoverEnd={handleHoverEnd}
        />
      )}

      {/* EDIT TOOLBAR + SELECTED-EVENT INSPECTOR */}
      {isEditing && (
        <>
          <EventEditToolbar
            count={editor.draft.length}
            isSaving={editor.isSaving}
            canUndo={editor.canUndo}
            canRedo={editor.canRedo}
            canAdd={editor.canAddAtPlayhead}
            eventsDirty={editor.isDirty}
            rotation={rotation}
            isRenamed={isNewName}
            hasChanges={editor.isDirty || isNewName}
            onAdd={editor.addAtPlayhead}
            onUndo={editor.undo}
            onRedo={editor.redo}
            onRevert={handleRevert}
            onRotate={handleRotation}
            onOpenRename={openRenameModal}
            onCancel={exitEditor}
            onSave={requestCommit}
          />
          <EventInspector
            span={editor.selectedSpan}
            currentTime={currentTime}
            onNudge={editor.nudgeSelected}
            onSetToPlayhead={setEdgeToPlayhead}
            onDelete={deleteSelected}
          />
        </>
      )}

      {/* CONTROLS */}
      <VideoControls
        showControls={showControls}
        isPlaying={isPlaying}
        playbackRate={playbackRate}
        hasEvents={navEvents.length > 0}
        autoPlayMode={autoPlayMode}
        hasNext={hasNext}
        shuffleRemaining={shuffleRemaining}
        onPressStart={handlePressStart}
        onPressEnd={handlePressEnd}
        onHoverStart={handleHoverStart}
        onHoverEnd={handleHoverEnd}
        onSkip={skip}
        onPrevEvent={prevEvent}
        onNextEvent={nextEvent}
        onTogglePlay={togglePlay}
        onCycleAutoPlayMode={cycleAutoPlayMode}
        onChangeSpeed={changeSpeed}
        onOpenRename={openRenameModal}
        onToggleDisqualified={handleDisqualified}
        onRotate={handleRotation}
        onClose={handleClose}
        quality={quality}
        onChangeQuality={selectQuality}
        onEditEvents={handleEditEvents}
        isEditingEvents={isEditing}
      />

      {/* RENAME MODAL */}
      {showRenameModal && (
        <VideoRenameDialog
          tempName={tempName}
          onChangeName={setTempName}
          onDefault={handleRenameDefault}
          onCancel={handleRenameCancel}
          onSave={handleRenameSave}
        />
      )}

      <PlayerConfirmDialogs
        discardAction={discardAction}
        onDiscardConfirm={handleDiscardConfirm}
        onDiscardCancel={handleDiscardCancel}
        pendingRevert={pendingRevert}
        onRevertConfirm={handleRevertConfirm}
        onRevertCancel={handleRevertCancel}
        pendingCommit={pendingCommit}
        onCommitConfirm={handleCommitConfirm}
        onCommitCancel={handleCommitCancel}
      />
    </div>
  );
};

export default VideoPlayerCompressModalV2;
