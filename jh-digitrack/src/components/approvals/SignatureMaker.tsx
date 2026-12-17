import { useEffect, useRef, useState } from "react";
import { Keyboard, PenLine } from "lucide-react";

import "@fontsource/dancing-script/latin-400.css";
import "@fontsource/great-vibes/latin-400.css";
import "@fontsource/pacifico/latin-400.css";
import "@fontsource/satisfy/latin-400.css";
import "@fontsource/allura/latin-400.css";
import "@fontsource/sacramento/latin-400.css";
import "@fontsource/alex-brush/latin-400.css";
import "@fontsource/caveat/latin-400.css";
import "@fontsource/parisienne/latin-400.css";
import "@fontsource/homemade-apple/latin-400.css";

import { Input } from "@/components/ui/input";
import { useCurrentJhUser } from "@/hooks/auth";
import { cn } from "@/lib/utils";

import { SignaturePad, type SignaturePadHandle } from "./SignaturePad";

export const SIGNATURE_FONTS = [
  "Dancing Script", "Great Vibes", "Pacifico", "Satisfy", "Allura",
  "Sacramento", "Alex Brush", "Caveat", "Parisienne", "Homemade Apple",
];

export const SIGNATURE_COLORS = [
  { name: "Black", value: "#111827" },
  { name: "Navy", value: "#1e2a78" },
  { name: "Blue", value: "#1d4ed8" },
  { name: "Maroon", value: "#972e26" },
  { name: "Green", value: "#166534" },
  { name: "Purple", value: "#6b21a8" },
];

type Mode = "draw" | "type";

/**
 * Make a signature: draw it (or upload an image), or type a name and pick one of ten
 * handwriting fonts. Either way, choose the ink colour. Reports the result as a PNG data URL.
 */
export function SignatureMaker({ onChange }: { onChange: (image: string | null) => void }) {
  const { data: me } = useCurrentJhUser();
  const [mode, setMode] = useState<Mode>("draw");
  const [color, setColor] = useState(SIGNATURE_COLORS[1].value);
  const [text, setText] = useState("");
  const [font, setFont] = useState(SIGNATURE_FONTS[0]);
  const pad = useRef<SignaturePadHandle>(null);

  // Start the typed signature from my name; I can change it.
  useEffect(() => {
    if (!text && me?.full_name) setText(me.full_name);
  }, [me?.full_name, text]);

  useEffect(() => {
    if (mode === "draw") {
      onChange(pad.current?.toDataURL() ?? null);
      return;
    }
    let stale = false;
    typedSignature(text, font, color).then((image) => !stale && onChange(image));
    return () => { stale = true; };
    // onChange is a setter from the parent; leaving it out avoids a loop on inline functions.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, text, font, color]);

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <div className="flex rounded-md border p-0.5" role="tablist" aria-label="How to sign">
          {([["draw", "Draw", PenLine], ["type", "Type", Keyboard]] as const).map(([id, label, Icon]) => (
            <button key={id} type="button" role="tab" aria-selected={mode === id} onClick={() => setMode(id)}
              className={cn("flex items-center gap-1 rounded px-2 py-1 text-xs", mode === id ? "bg-[#972e26] text-white" : "text-slate-600 hover:text-slate-900")}>
              <Icon className="h-3.5 w-3.5" /> {label}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-1" role="radiogroup" aria-label="Ink colour">
          {SIGNATURE_COLORS.map((c) => (
            <button key={c.value} type="button" role="radio" aria-checked={color === c.value} aria-label={c.name} title={c.name}
              onClick={() => setColor(c.value)}
              className={cn("h-5 w-5 rounded-full ring-offset-1", color === c.value && "ring-2 ring-slate-400")}
              style={{ backgroundColor: c.value }} />
          ))}
        </div>
      </div>

      {mode === "draw" ? (
        <SignaturePad ref={pad} color={color} onChange={(ink) => onChange(ink ? pad.current?.toDataURL() ?? null : null)} />
      ) : (
        <div className="space-y-2">
          <Input value={text} maxLength={60} onChange={(e) => setText(e.target.value)} placeholder="Type your name" aria-label="Signature text" />
          <div className="grid max-h-56 grid-cols-2 gap-1.5 overflow-y-auto" role="radiogroup" aria-label="Signature style">
            {SIGNATURE_FONTS.map((f) => (
              <button key={f} type="button" role="radio" aria-checked={font === f} aria-label={f} title={f} onClick={() => setFont(f)}
                className={cn("truncate rounded-md border bg-white px-2 py-1.5 text-left text-xl leading-tight",
                  font === f ? "border-[#972e26] ring-1 ring-[#972e26]" : "hover:bg-slate-50")}
                style={{ fontFamily: `"${f}", cursive`, color }}>
                {text || "Your name"}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/** Draw the typed name in the chosen font and colour on a canvas that fits it, as a PNG. */
async function typedSignature(text: string, font: string, color: string): Promise<string | null> {
  const value = text.trim();
  if (!value) return null;
  const size = 96;
  const css = `${size}px "${font}"`;
  await document.fonts.load(css, value); // canvas does not wait for web fonts by itself
  const measure = document.createElement("canvas").getContext("2d")!;
  measure.font = css;
  const metrics = measure.measureText(value);
  const ascent = Math.ceil(metrics.actualBoundingBoxAscent || size);
  const descent = Math.ceil(metrics.actualBoundingBoxDescent || size * 0.3);
  const left = Math.ceil(metrics.actualBoundingBoxLeft || 0);
  const pad = 16;
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(left + (metrics.actualBoundingBoxRight || metrics.width)) + pad * 2;
  canvas.height = ascent + descent + pad * 2;
  const ctx = canvas.getContext("2d")!;
  ctx.font = css;
  ctx.fillStyle = color;
  ctx.textBaseline = "alphabetic";
  ctx.fillText(value, pad + left, pad + ascent);
  return canvas.toDataURL("image/png");
}
