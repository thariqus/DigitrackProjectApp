import { useState } from "react";

import ConfirmationDialog from "@/components/ConfirmationDialog";

/** Asks before closing a panel that holds unsaved work, however it is closed (outside click, Escape, X). */
export function useCloseGuard({ dirty, busy, title, message, onOpenChange }: {
  dirty: boolean;
  busy: boolean;
  title: string;
  message: string;
  onOpenChange: (open: boolean) => void;
}) {
  const [asking, setAsking] = useState(false);
  const requestClose = (open: boolean) => {
    if (busy) return;
    if (!open && dirty) setAsking(true);
    else onOpenChange(open);
  };
  const guard = (
    <ConfirmationDialog open={asking} onOpenChange={setAsking} title={title} message={message}
      confirmLabel="Close without saving" dismissLabel="Keep editing" onConfirm={() => onOpenChange(false)} />
  );
  return { requestClose, guard };
}
