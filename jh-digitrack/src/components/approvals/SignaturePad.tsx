import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import { Eraser, Upload } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";

export interface SignaturePadHandle {
  /** The drawing cropped to its ink as a PNG data URL, or null when nothing is drawn. */
  toDataURL: () => string | null;
  clear: () => void;
}

const INK = "#1e2a78";
const PAD_HEIGHT = 160;

interface SignaturePadProps {
  onChange?: (hasInk: boolean) => void;
  /** Ink colour; changing it recolours what is already drawn (not an uploaded image). */
  color?: string;
}

/** Draw a signature with mouse, pen or finger, or load an image of one. */
export const SignaturePad = forwardRef<SignaturePadHandle, SignaturePadProps>(
  function SignaturePad({ onChange, color = INK }, ref) {
    const canvas = useRef<HTMLCanvasElement>(null);
    const upload = useRef<HTMLInputElement>(null);
    const drawing = useRef(false);
    const uploaded = useRef(false);
    const [hasInk, setHasInk] = useState(false);

    const markInk = (value: boolean) => {
      setHasInk(value);
      onChange?.(value);
    };

    // Size the canvas to its box at the screen's pixel density, so lines stay sharp.
    useEffect(() => {
      const el = canvas.current!;
      const ratio = window.devicePixelRatio || 1;
      el.width = el.clientWidth * ratio;
      el.height = PAD_HEIGHT * ratio;
      const ctx = el.getContext("2d")!;
      ctx.scale(ratio, ratio);
      ctx.lineWidth = 2.2;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.strokeStyle = color;
      // Only the first colour matters here; the effect below follows changes.
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    useEffect(() => {
      const el = canvas.current!;
      const ctx = el.getContext("2d")!;
      ctx.strokeStyle = color;
      if (!hasInk || uploaded.current) return;
      // Paint the new colour over the existing strokes only.
      ctx.save();
      ctx.globalCompositeOperation = "source-in";
      ctx.fillStyle = color;
      ctx.fillRect(0, 0, el.width, el.height);
      ctx.restore();
      onChange?.(true);
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [color]);

    const point = (e: React.PointerEvent) => {
      const box = canvas.current!.getBoundingClientRect();
      return { x: e.clientX - box.left, y: e.clientY - box.top };
    };

    const start = (e: React.PointerEvent) => {
      e.currentTarget.setPointerCapture(e.pointerId);
      drawing.current = true;
      const ctx = canvas.current!.getContext("2d")!;
      const { x, y } = point(e);
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + 0.1, y + 0.1); // a tap leaves a dot
      ctx.stroke();
    };

    const move = (e: React.PointerEvent) => {
      if (!drawing.current) return;
      const ctx = canvas.current!.getContext("2d")!;
      const { x, y } = point(e);
      ctx.lineTo(x, y);
      ctx.stroke();
    };

    const end = () => {
      if (!drawing.current) return;
      drawing.current = false;
      markInk(true);
    };

    const clear = () => {
      const el = canvas.current!;
      el.getContext("2d")!.clearRect(0, 0, el.width, el.height);
      uploaded.current = false;
      markInk(false);
    };

    const loadImage = (file: File | undefined) => {
      if (!file) return;
      if (!/^image\/(png|jpeg)$/.test(file.type)) return toast.error("Upload a PNG or JPEG image of your signature.");
      if (file.size > 2 * 1024 * 1024) return toast.error("The image is larger than 2MB.");
      const img = new Image();
      img.onload = () => {
        clear();
        const el = canvas.current!;
        const w = el.clientWidth, h = PAD_HEIGHT;
        const scale = Math.min(w / img.width, h / img.height) * 0.9;
        const dw = img.width * scale, dh = img.height * scale;
        el.getContext("2d")!.drawImage(img, (w - dw) / 2, (h - dh) / 2, dw, dh);
        uploaded.current = true;
        markInk(true);
        URL.revokeObjectURL(img.src);
      };
      img.src = URL.createObjectURL(file);
    };

    // Read the canvas itself (not hasInk state): onChange fires before React has re-rendered.
    useImperativeHandle(ref, () => ({ toDataURL: () => cropToInk(canvas.current!), clear }), []);

    return (
      <div className="space-y-2">
        <div className="relative rounded-md border border-dashed bg-white">
          <canvas
            ref={canvas}
            className="block w-full touch-none cursor-crosshair"
            style={{ height: PAD_HEIGHT }}
            onPointerDown={start}
            onPointerMove={move}
            onPointerUp={end}
            onPointerLeave={end}
            aria-label="Signature pad: draw your signature"
          />
          {!hasInk && (
            <span className="pointer-events-none absolute inset-0 flex items-center justify-center text-sm text-muted-foreground">
              Sign here
            </span>
          )}
          <span className="pointer-events-none absolute bottom-6 left-6 right-6 border-b border-slate-300" />
        </div>
        <div className="flex items-center gap-2">
          <Button type="button" variant="outline" size="sm" onClick={clear} disabled={!hasInk}>
            <Eraser className="h-4 w-4" /> Clear
          </Button>
          <input ref={upload} type="file" accept="image/png,image/jpeg" className="hidden"
            onChange={(e) => { loadImage(e.target.files?.[0]); e.target.value = ""; }} />
          <Button type="button" variant="outline" size="sm" onClick={() => upload.current?.click()}>
            <Upload className="h-4 w-4" /> Upload image
          </Button>
        </div>
      </div>
    );
  },
);

/** Copy just the inked area (plus a small margin) so the stamp has no empty space around it. */
function cropToInk(el: HTMLCanvasElement): string | null {
  const ctx = el.getContext("2d")!;
  const { width, height } = el;
  const data = ctx.getImageData(0, 0, width, height).data;
  let top = height, left = width, right = -1, bottom = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      // Ink: visible and not near-white (uploaded images often have a white background).
      if (data[i + 3] > 20 && (data[i] < 230 || data[i + 1] < 230 || data[i + 2] < 230)) {
        if (x < left) left = x;
        if (x > right) right = x;
        if (y < top) top = y;
        if (y > bottom) bottom = y;
      }
    }
  }
  if (right < 0) return null;
  const pad = 8;
  left = Math.max(0, left - pad); top = Math.max(0, top - pad);
  right = Math.min(width - 1, right + pad); bottom = Math.min(height - 1, bottom + pad);
  const out = document.createElement("canvas");
  out.width = right - left + 1;
  out.height = bottom - top + 1;
  out.getContext("2d")!.drawImage(el, left, top, out.width, out.height, 0, 0, out.width, out.height);
  return out.toDataURL("image/png");
}
