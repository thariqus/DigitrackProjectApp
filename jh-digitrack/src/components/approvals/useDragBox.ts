import type { PointerEvent as ReactPointerEvent, RefObject } from "react";

interface Box { x: number; y: number; w: number; h?: number }

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/**
 * Moves and resizes a box on a PDF page, in fractions of the page (the parent element).
 * The box never leaves its page; `reserve` keeps room under it, for the signature caption.
 */
export function useDragBox<T extends Box>(ref: RefObject<HTMLDivElement | null>, box: T, onChange: (next: T) => void, min: { w: number; h?: number }, reserve = 0) {
  const place = (from: T, dx: number, dy: number) => {
    const page = ref.current!.parentElement!.getBoundingClientRect();
    const height = from.h ?? ref.current!.offsetHeight / page.height;
    onChange({ ...from, x: clamp(from.x + dx, 0, 1 - from.w), y: clamp(from.y + dy, 0, Math.max(0, 1 - height - reserve)) });
  };

  const track = (mode: "move" | "resize") => (e: ReactPointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    ref.current!.focus();
    const page = ref.current!.parentElement!.getBoundingClientRect();
    const start = { x: e.clientX, y: e.clientY };
    const onMove = (ev: PointerEvent) => {
      const dx = (ev.clientX - start.x) / page.width;
      const dy = (ev.clientY - start.y) / page.height;
      if (mode === "move") return place(box, dx, dy);
      onChange({
        ...box,
        w: clamp(box.w + dx, min.w, 1 - box.x),
        ...(box.h !== undefined ? { h: clamp(box.h + dy, min.h ?? 0, 1 - box.y - reserve) } : {}),
      });
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  };

  /** Arrow keys nudge the box, for people who cannot drag. Returns true when it used the key. */
  const nudge = (e: React.KeyboardEvent) => {
    const step = e.shiftKey ? 0.05 : 0.01;
    const moves: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    const m = moves[e.key];
    if (!m) return false;
    e.preventDefault();
    place(box, m[0], m[1]);
    return true;
  };

  return { track, nudge };
}
