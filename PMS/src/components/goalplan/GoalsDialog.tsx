import { useEffect, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { BTN_ICON } from "./fields";

interface Props {
  open: boolean;
  title: string;
  subtitle?: ReactNode;
  onClose: () => void;
  // Buttons at the bottom, such as Save draft; the ✕ in the header closes.
  actions?: ReactNode;
  children: ReactNode;
  size?: "lg" | "md"; // md: a short form, sized to its content
}

// One perspective's goals in a pop-up. The goals table fills it and scrolls inside; the open
// goal's details slide in on its right.
export default function GoalsDialog({ open, title, subtitle, onClose, actions, children, size = "lg" }: Props) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;
  // On the body, so a pop-up opened from inside another one is not clipped by it.
  return createPortal(
    <div className="fixed inset-0 z-[99999] flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-gray-900/30" onClick={onClose} />
      <div role="dialog" aria-modal="true" aria-label={title}
        className={`relative flex w-full flex-col overflow-hidden rounded-lg bg-white shadow-xl [contain:inline-size] ${
          size === "md" ? "max-h-[88dvh] max-w-2xl" : "h-[min(88dvh,820px)] max-w-[1400px]"}`}>
        <div className="flex shrink-0 items-center justify-between gap-3 border-b bg-rose-50/70 px-4 py-3">
          <div className="min-w-0">
            <h2 className="truncate text-lg font-semibold text-gray-800">{title}</h2>
            {subtitle && <p className="mt-0.5 text-xs text-gray-500">{subtitle}</p>}
          </div>
          <button type="button" aria-label="Close" className={BTN_ICON} onClick={onClose}>
            <X className="size-5" />
          </button>
        </div>
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto p-4">{children}</div>
        {actions && <div className="flex shrink-0 items-center justify-end gap-2 border-t px-4 py-3">{actions}</div>}
      </div>
    </div>,
    document.body
  );
}
