import { useEffect, useState } from "react";
import { Modal } from "@/components/ui/modal";
import { BOX_TEXTAREA_CLASS, BTN_OUTLINE, BTN_PRIMARY, FieldLabel } from "./fields";

export type Decision = "approve" | "reject";

interface Props {
  decision: Decision | null;
  subject: string; // e.g. "User J's yearly plan"
  busy: boolean;
  onClose: () => void;
  onConfirm: (decision: Decision, comment: string) => void;
}

// The manager's comment: required to reject, optional to approve.
export default function DecisionDialog({ decision, subject, busy, onClose, onConfirm }: Props) {
  const [comment, setComment] = useState("");
  useEffect(() => {
    if (decision) setComment("");
  }, [decision]);
  const rejecting = decision === "reject";

  return (
    <Modal isOpen={Boolean(decision)} onClose={onClose} className="m-4 max-w-lg p-6">
      <div className="flex flex-col gap-4">
        <div>
          <h2 className="text-xl font-semibold text-gray-800">{rejecting ? "Reject" : "Approve"} {subject}</h2>
          <p className="mt-1 text-sm text-gray-500">
            {rejecting ? "Tell the employee what to change. They can edit and send it again." : "Approving locks it. Add a comment if you like."}
          </p>
        </div>
        <div>
          <FieldLabel htmlFor="decision-comment" required={rejecting}>Comment</FieldLabel>
          <textarea id="decision-comment" autoFocus className={`${BOX_TEXTAREA_CLASS} mt-1 h-32`} value={comment}
            onChange={(e) => setComment(e.target.value)} />
        </div>
        <div className="flex gap-2 border-t pt-4">
          <button type="button" className={`${BTN_OUTLINE} w-full`} onClick={onClose}>Cancel</button>
          <button type="button" className={`${BTN_PRIMARY} w-full`} disabled={busy || (rejecting && !comment.trim())}
            onClick={() => decision && onConfirm(decision, comment.trim())}>
            {rejecting ? "Reject" : "Approve"}
          </button>
        </div>
      </div>
    </Modal>
  );
}
