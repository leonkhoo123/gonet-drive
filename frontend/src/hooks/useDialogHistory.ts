import { useBackButtonDismiss } from "@/hooks/useBackButtonDismiss";

export function useDialogHistory(isOpen: boolean, onClose: () => void) {
  useBackButtonDismiss(isOpen, onClose);
}
