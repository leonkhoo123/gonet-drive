import { useCallback, useState } from "react";

/**
 * Rename / disqualify / rotation-agnostic flag state for the video player.
 * Keeps the edited name, the rename dialog and the "disqualified" toggle in
 * one place and returns the handlers the controls and keyboard need.
 */
export function useVideoRename(fileName: string) {
  const [newName, setNewname] = useState("");
  const [isNewName, setisNewname] = useState(false);
  const [disqualified, setDisqualified] = useState(false);
  const [showRenameModal, setShowRenameModal] = useState(false);
  const [tempName, setTempName] = useState("");

  const handleRenameSave = useCallback(
    (name?: string) => {
      let finalName = (name ?? tempName).trim();
      const ext = fileName.includes(".")
        ? fileName.substring(fileName.lastIndexOf("."))
        : "";

      if (!finalName.includes(".") && ext) finalName += ext;

      if (finalName !== fileName) {
        setNewname(finalName);
        setisNewname(true);
      } else {
        // Reverted to the original name: drop any previously staged rename.
        setNewname("");
        setisNewname(false);
      }

      setShowRenameModal(false);
    },
    [tempName, fileName]
  );

  const handleRenameDefault = useCallback(() => {
    setNewname("");
    setisNewname(false);
    setShowRenameModal(false);
  }, []);

  const handleRenameCancel = useCallback(() => {
    setShowRenameModal(false);
  }, []);

  const openRenameModal = useCallback(() => {
    setTempName(newName);
    setShowRenameModal(true);
  }, [newName]);

  const handleDisqualified = useCallback(() => {
    setisNewname(false);
    setNewname("");
    setDisqualified((d) => !d);
  }, []);

  /** Clear every mark/dialog state — used when the player switches clips. */
  const resetRename = useCallback(() => {
    setNewname("");
    setisNewname(false);
    setDisqualified(false);
    setShowRenameModal(false);
    setTempName("");
  }, []);

  return {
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
  };
}
