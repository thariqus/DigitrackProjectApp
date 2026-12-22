import { useRef } from "react";
import { MessageSquarePlus, X } from "lucide-react";

import type { SignaturePlacement } from "@/types/adhoc";

import { SignatureCaption } from "./PageStamps";
import { useDragBox } from "./useDragBox";

interface SignatureStampProps {
  placement: SignaturePlacement;
  image: string;
  /** Name, employee ID and time, printed under the signature. */
  caption: string[];
  onChange: (next: SignaturePlacement) => void;
  onRemove: () => void;
  onComment: () => void;
}

/** Room for the caption under the signature, as a share of the page height. */
export const CAPTION_ROOM = 0.055;

/** My signature on a PDF page: drag to move, drag the corner to resize, or add a comment from its icon. */
export function SignatureStamp({ placement, image, caption, onChange, onRemove, onComment }: SignatureStampProps) {
  const box = useRef<HTMLDivElement>(null);
  const { track, nudge } = useDragBox(box, placement, onChange, { w: 0.06, h: 0.03 }, CAPTION_ROOM);
  const onKey = (e: React.KeyboardEvent) => {
    if (e.target !== box.current) return; // a key on one of the buttons
    if (e.key === "Delete" || e.key === "Backspace") return onRemove();
    nudge(e);
  };
  const stop = (e: React.PointerEvent) => e.stopPropagation();

  return (
    <div
      ref={box}
      role="group"
      tabIndex={0}
      aria-label="Your signature on this page: drag to move, arrow keys to nudge, Delete to remove"
      onPointerDown={track("move")}
      onKeyDown={onKey}
      className="absolute cursor-move touch-none rounded-sm border-2 border-dashed border-[#972e26] bg-[#972e26]/5 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#972e26]/50"
      style={{ left: `${placement.x * 100}%`, top: `${placement.y * 100}%`, width: `${placement.w * 100}%`, height: `${placement.h * 100}%` }}
    >
      <img src={image} alt="" draggable={false} className="pointer-events-none h-full w-full object-contain" />
      <SignatureCaption lines={caption} />
      <button type="button" aria-label="Add a comment" title="Add a comment" onPointerDown={stop} onClick={onComment}
        className="absolute -top-3 right-4 flex h-5 w-5 items-center justify-center rounded-full border border-[#972e26] bg-white text-[#972e26] shadow">
        <MessageSquarePlus className="h-3 w-3" />
      </button>
      <button type="button" aria-label="Remove this signature" onPointerDown={stop} onClick={onRemove}
        className="absolute -right-2.5 -top-3 flex h-5 w-5 items-center justify-center rounded-full bg-[#972e26] text-white shadow">
        <X className="h-3 w-3" />
      </button>
      <span aria-hidden onPointerDown={track("resize")}
        className="absolute -bottom-1.5 -right-1.5 h-3 w-3 cursor-se-resize rounded-sm border-2 border-white bg-[#972e26]" />
    </div>
  );
}
