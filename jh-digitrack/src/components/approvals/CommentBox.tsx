import { useLayoutEffect, useRef } from "react";
import { GripHorizontal, X } from "lucide-react";

import type { PageComment } from "@/types/adhoc";

import { CommentAuthor } from "./PageStamps";
import { useDragBox } from "./useDragBox";

interface CommentBoxProps {
  comment: PageComment;
  /** Printed above the text, as everyone else will see it. */
  author: string;
  onChange: (next: PageComment) => void;
  onRemove: () => void;
}

/** My comment on a PDF page: type in it, drag its top bar to move it, drag the corner for its width. */
export function CommentBox({ comment, author, onChange, onRemove }: CommentBoxProps) {
  const box = useRef<HTMLDivElement>(null);
  const text = useRef<HTMLTextAreaElement>(null);
  const { track, nudge } = useDragBox(box, comment, onChange, { w: 0.12 });

  // The box grows with its text, as it will look on the signed copy.
  useLayoutEffect(() => {
    const el = text.current!;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [comment.text, comment.w]);

  return (
    <div ref={box} tabIndex={-1} className="absolute rounded-sm border border-amber-400 bg-amber-50 shadow-sm focus:outline-none"
      style={{ left: `${comment.x * 100}%`, top: `${comment.y * 100}%`, width: `${comment.w * 100}%` }}>
      <button type="button" aria-label="Move this comment: drag, or use the arrow keys" onPointerDown={track("move")} onKeyDown={nudge}
        className="absolute -top-4 left-0 flex h-4 w-8 cursor-move touch-none items-center justify-center rounded-t bg-amber-400 text-white">
        <GripHorizontal className="h-3 w-3" />
      </button>
      <button type="button" aria-label="Remove this comment" onClick={onRemove}
        className="absolute -right-2 -top-2.5 flex h-5 w-5 items-center justify-center rounded-full bg-amber-500 text-white shadow">
        <X className="h-3 w-3" />
      </button>
      <div className="px-[0.75cqmin] pt-[0.75cqmin] text-[1.5cqmin] leading-tight"><CommentAuthor name={author} /></div>
      <textarea ref={text} autoFocus rows={1} maxLength={500} value={comment.text} placeholder="Write a comment" aria-label="Comment"
        onChange={(e) => onChange({ ...comment, text: e.target.value })}
        className="block w-full resize-none overflow-hidden bg-transparent px-[0.75cqmin] pb-[0.75cqmin] text-[1.5cqmin] leading-tight text-slate-900 outline-none" />
      <span aria-hidden onPointerDown={track("resize")}
        className="absolute -bottom-1.5 -right-1.5 h-3 w-3 cursor-ew-resize touch-none rounded-sm border-2 border-white bg-amber-500" />
    </div>
  );
}
