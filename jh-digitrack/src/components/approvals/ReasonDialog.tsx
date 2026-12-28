import { useEffect, useState } from "react";
import { Loader2, TriangleAlert, type LucideIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";

interface ReasonDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  /** Shown as a warning under the reason. */
  note?: string;
  placeholder: string;
  confirmLabel: string;
  icon: LucideIcon;
  /** Text to start from. */
  initialReason?: string;
  busy: boolean;
  onConfirm: (reason: string) => void;
}

/** Asks for a reason before an action; it cannot be confirmed without one. */
export function ReasonDialog({
  open, onOpenChange, title, description, note, placeholder, confirmLabel, icon: Icon, initialReason = "", busy, onConfirm,
}: ReasonDialogProps) {
  const [reason, setReason] = useState("");

  useEffect(() => {
    if (open) setReason(initialReason);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  return (
    <Dialog open={open} onOpenChange={(next) => !busy && onOpenChange(next)}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <Textarea autoFocus value={reason} onChange={(e) => setReason(e.target.value)} aria-label="Reason"
          placeholder={placeholder} className="h-28 min-h-0 resize-none overflow-y-auto [field-sizing:fixed]" />
        {note && (
          <p className="flex items-center gap-1.5 text-xs font-medium text-[#972e26]">
            <TriangleAlert className="h-3.5 w-3.5 shrink-0" /> {note}
          </p>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>Back</Button>
          <Button className="bg-[#972e26] text-white hover:bg-[#972e26]/90" onClick={() => onConfirm(reason.trim())} disabled={busy || !reason.trim()}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Icon className="h-4 w-4" />} {confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
