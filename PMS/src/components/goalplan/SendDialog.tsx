import { useEffect, useState } from "react";
import { Send } from "lucide-react";
import { Modal } from "@/components/ui/modal";
import { BOX_TEXTAREA_CLASS, BTN_OUTLINE, BTN_PRIMARY, FieldLabel } from "./fields";

interface Props {
  open: boolean;
  initialComment: string;
  busy: boolean;
  onClose: () => void;
  onSend: (comment: string) => void;
}

// Send for approval asks for the comment here; it is required.
export default function SendDialog({ open, initialComment, busy, onClose, onSend }: Props) {
  const [comment, setComment] = useState(initialComment);
  useEffect(() => {
    if (open) setComment(initialComment);
  }, [open, initialComment]);

  return (
    <Modal isOpen={open} onClose={onClose} className="m-4 max-w-lg p-6">
      <div className="flex flex-col gap-4">
        <div>
          <h2 className="text-xl font-semibold text-gray-800">Send for approval</h2>
          <p className="mt-1 text-sm text-gray-500">Add a comment for your manager.</p>
        </div>
        <div>
          <FieldLabel htmlFor="send-comment" required>Comment</FieldLabel>
          <textarea id="send-comment" autoFocus className={`${BOX_TEXTAREA_CLASS} mt-1 h-32`} value={comment}
            onChange={(e) => setComment(e.target.value)} />
        </div>
        <div className="flex gap-2 border-t pt-4">
          <button type="button" className={`${BTN_OUTLINE} w-full`} onClick={onClose}>Cancel</button>
          <button type="button" className={`${BTN_PRIMARY} w-full`} disabled={busy || !comment.trim()} onClick={() => onSend(comment.trim())}>
            <Send className="size-4" /> Send
          </button>
        </div>
      </div>
    </Modal>
  );
}
