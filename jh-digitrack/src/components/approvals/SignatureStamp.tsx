import { useRef } from "react";
import { X } from "lucide-react";

import type { SignaturePlacement } from "@/types/adhoc";

interface SignatureStampProps {
  placement: SignaturePlacement;
  image: string;
  onChange: (next: SignaturePlacement) => void;
  onRemove: () => void;
}

const MIN_W = 0.06;
const MIN_H = 0.03;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/**
 * My signature on a PDF page: drag to move, drag the corner to resize. Works in fractions of
 * the page (the parent box is the page), so the server can stamp it at any size.
 */
export function SignatureStamp({ placement, image, onChange, onRemove }: SignatureStampProps) {
  const box = useRef<HTMLDivElement>(null);

  const track = (e: React.PointerEvent, mode: "move" | "resize") => {
    e.preventDefault();
    e.stopPropagation();
    const page = box.current!.parentElement!.getBoundingClientRect();
    const start = { x: e.clientX, y: e.clientY, p: placement };
    const onMove = (ev: PointerEvent) => {
      const dx = (ev.clientX - start.x) / page.width;
      const dy = (ev.clientY - start.y) / page.height;
      const p = start.p;
      if (mode === "move") {
        onChange({ ...p, x: clamp(p.x + dx, 0, 1 - p.w), y: clamp(p.y + dy, 0, 1 - p.h) });
      } else {
        onChange({ ...p, w: clamp(p.w + dx, MIN_W, 1 - p.x), h: clamp(p.h + dy, MIN_H, 1 - p.y) });
      }
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  // Arrow keys nudge the stamp for people who cannot drag.
  const onKey = (e: React.KeyboardEvent) => {
    const step = e.shiftKey ? 0.05 : 0.01;
    const moves: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    if (e.key === "Delete" || e.key === "Backspace") return onRemove();
    const m = moves[e.key];
    if (!m) return;
    e.preventDefault();
    onChange({ ...placement, x: clamp(placement.x + m[0], 0, 1 - placement.w), y: clamp(placement.y + m[1], 0, 1 - placement.h) });
  };

  return (
    <div
      ref={box}
      role="button"
      tabIndex={0}
      aria-label="Your signature on this page: drag to move, arrow keys to nudge, Delete to remove"
      onPointerDown={(e) => track(e, "move")}
      onKeyDown={onKey}
      className="group absolute cursor-move touch-none rounded-sm border-2 border-dashed border-[#972e26] bg-[#972e26]/5 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#972e26]/50"
      style={{ left: `${placement.x * 100}%`, top: `${placement.y * 100}%`, width: `${placement.w * 100}%`, height: `${placement.h * 100}%` }}
    >
      <img src={image} alt="" draggable={false} className="pointer-events-none h-full w-full object-contain" />
      <button type="button" aria-label="Remove this signature" onPointerDown={(e) => e.stopPropagation()} onClick={onRemove}
        className="absolute -right-2.5 -top-2.5 flex h-5 w-5 items-center justify-center rounded-full bg-[#972e26] text-white shadow">
        <X className="h-3 w-3" />
      </button>
      <span aria-hidden onPointerDown={(e) => track(e, "resize")}
        className="absolute -bottom-1.5 -right-1.5 h-3 w-3 cursor-se-resize rounded-sm border-2 border-white bg-[#972e26]" />
    </div>
  );
}
