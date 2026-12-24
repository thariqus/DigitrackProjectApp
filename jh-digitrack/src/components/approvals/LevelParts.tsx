import { PenLine } from "lucide-react";

import { cn } from "@/lib/utils";

/** Same limit as MAX_LEVEL_NAME in helpers/adhoc_levels.py. */
export const MAX_LEVEL_NAME = 60;

interface SignToggleProps {
  on: boolean;
  /** What the switch is for, read by screen readers. */
  label: string;
  /** Words next to the pen; only the pen shows without them. */
  text?: string;
  disabled?: boolean;
  onChange: (on: boolean) => void;
}

/** The pen that says someone, or a whole level, must sign to approve. */
export function SignToggle({ on, label, text, disabled, onChange }: SignToggleProps) {
  return (
    <button type="button" aria-pressed={on} aria-label={label} disabled={disabled} onClick={() => onChange(!on)}
      title={on ? "Must sign to approve. Click to stop asking." : "Can approve without signing. Click to ask for a signature."}
      className={cn(
        "inline-flex h-6 shrink-0 items-center gap-1 rounded-full border px-2 text-xs transition-colors focus-visible:ring-2 focus-visible:ring-brand-600/40 disabled:opacity-60",
        on ? "border-brand-600 bg-brand-600 text-white hover:bg-brand-600/90" : "border-dashed border-brand-300 bg-white text-brand-700 hover:border-brand-600 hover:text-brand-600",
      )}>
      <PenLine className="h-3 w-3" /> {text}
    </button>
  );
}
