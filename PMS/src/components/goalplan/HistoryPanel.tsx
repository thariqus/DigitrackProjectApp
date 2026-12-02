import { useEffect } from "react";
import { History, X } from "lucide-react";
import { useGoalHistory, type HistoryEvent, type HistoryKind } from "@/hooks/goalplan";
import { BTN_ICON } from "./fields";

// Same colours as the sidebar dots: Draft grey, Pending amber, Approved green, Rejected red.
const KIND_STYLE: Record<HistoryKind, { label: string; dot: string; text: string; comment: string }> = {
  drafted: { label: "Drafted", dot: "bg-st-draft", text: "text-gray-700", comment: "border-gray-300 bg-gray-50" },
  saved: { label: "Draft updated", dot: "bg-st-draft", text: "text-gray-700", comment: "border-gray-300 bg-gray-50" },
  sent: { label: "Sent for approval", dot: "bg-st-pending", text: "text-st-pending", comment: "border-st-pending-line bg-st-pending-soft" },
  rejected: { label: "Rejected", dot: "bg-st-rejected", text: "text-st-rejected", comment: "border-st-rejected-line bg-st-rejected-soft" },
  approved: { label: "Approved", dot: "bg-st-approved", text: "text-st-approved", comment: "border-st-approved-line bg-st-approved-soft" },
};

export function HistoryButton({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" aria-label="History" title="History" className={BTN_ICON} onClick={onClick}>
      <History className="size-5" />
    </button>
  );
}

interface Props {
  open: boolean;
  onClose: () => void;
  doctype: "JH Goal Plan" | "JH Goal Quarterly Review";
  name?: string | null;
  title: string;
  // Last review: only the comments sent for approval and the manager's decisions, newest first (no draft saves).
  commentsOnly?: boolean;
}

// Slides in from the right with the record's activity, newest first.
export default function HistoryPanel({ open, onClose, doctype, name, title, commentsOnly }: Props) {
  const { data, isLoading } = useGoalHistory(doctype, name, open);
  const events = (data ?? []).filter((e) => !commentsOnly || (e.comment && e.kind !== "saved"));
  const heading = commentsOnly ? `${title} · last review` : `${title} history`;

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  return (
    <div className={`fixed inset-0 z-[99999] ${open ? "" : "pointer-events-none"}`} aria-hidden={!open}>
      <div className={`absolute inset-0 bg-gray-900/30 transition-opacity duration-300 ${open ? "opacity-100" : "opacity-0"}`} onClick={onClose} />
      <aside role="dialog" aria-label={heading}
        className={`absolute inset-y-0 right-0 flex w-full max-w-md flex-col bg-white shadow-xl transition-transform duration-300 ease-out ${open ? "translate-x-0" : "translate-x-full"}`}>
        <div className="flex shrink-0 items-center justify-between gap-3 border-b bg-rose-50/70 px-4 py-3">
          <div className="flex items-center gap-2">
            <History className="size-5 text-[#972e26]" />
            <h2 className="text-lg font-semibold text-gray-800">{heading}</h2>
          </div>
          <button type="button" aria-label="Close" className={BTN_ICON} onClick={onClose}>
            <X className="size-5" />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
          {!name ? (
            <p className="text-sm text-gray-500">Nothing saved yet.</p>
          ) : isLoading ? (
            <p className="text-sm text-gray-500">Loading…</p>
          ) : !events.length ? (
            <p className="text-sm text-gray-500">{commentsOnly ? "No comments yet." : "No activity yet."}</p>
          ) : (
            <ol className="relative ml-1.5 border-l border-gray-200">
              {events.map((event, i) => <HistoryItem key={i} event={event} />)}
            </ol>
          )}
        </div>
      </aside>
    </div>
  );
}

function HistoryItem({ event }: { event: HistoryEvent }) {
  const style = KIND_STYLE[event.kind];
  return (
    <li className="mb-5 ml-5 last:mb-0">
      <span className={`absolute -left-1.5 mt-1 size-3 rounded-full ring-4 ring-white ${style.dot}`} />
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <p className={`text-sm font-semibold ${style.text}`}>
          {event.scope !== "Yearly" && <span className="mr-1 rounded bg-gray-100 px-1.5 py-0.5 text-xs font-medium text-gray-600">{event.scope}</span>}
          {style.label}
        </p>
        <time className="text-xs text-gray-500">{formatWhen(event.at)}</time>
      </div>
      <p className="mt-0.5 text-xs text-gray-500">by {event.by}</p>
      {event.comment && (
        <blockquote className={`mt-2 rounded-md border-l-4 px-3 py-2 ${style.comment}`}>
          <p className="text-xs font-semibold text-gray-700">{event.comment_by === "manager" ? "Manager comment" : "Employee comment"}</p>
          <p className="mt-0.5 whitespace-pre-wrap text-sm text-gray-800">{event.comment}</p>
        </blockquote>
      )}
    </li>
  );
}

function formatWhen(at: string) {
  const date = new Date(at.replace(" ", "T"));
  if (Number.isNaN(date.getTime())) return at;
  return date.toLocaleString(undefined, { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}
