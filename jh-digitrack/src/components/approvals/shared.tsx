import { cn } from "@/lib/utils";
import type { ApproverStatus, RequestStatus } from "@/types/adhoc";

// Toned to the maroon theme; one colour per state across the list, chain and history.
type Status = RequestStatus | ApproverStatus | "Reassigned";
const STATUS_STYLE: Record<Status, string> = {
  Pending: "bg-amber-50 text-amber-800 ring-amber-200",
  Waiting: "bg-slate-50 text-slate-500 ring-slate-200",
  Approved: "bg-emerald-50 text-emerald-800 ring-emerald-200",
  Rejected: "bg-red-50 text-[#972e26] ring-red-200",
  Cancelled: "bg-slate-100 text-slate-600 ring-slate-300",
  Reassigned: "bg-slate-100 text-slate-600 ring-slate-300",
};

// One maroon scale: solid once approved, outlined while it is their turn, pale while waiting, darkest when rejected.
export const APPROVER_TONE: Record<ApproverStatus, { dot: string; badge: string }> = {
  Approved: { dot: "bg-brand-600 text-white", badge: "bg-brand-600 text-white ring-brand-600" },
  Pending: { dot: "bg-white text-brand-600 ring-2 ring-inset ring-brand-600", badge: "bg-brand-100 text-brand-700 ring-brand-300" },
  Waiting: { dot: "bg-brand-100 text-brand-700", badge: "bg-white text-brand-500 ring-brand-200" },
  Rejected: { dot: "bg-brand-900 text-white", badge: "bg-brand-900 text-white ring-brand-900" },
};

export function StatusBadge({ status, className }: { status: Status; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset",
        STATUS_STYLE[status],
        className,
      )}
    >
      {status}
    </span>
  );
}

export function formatAmount(amount: number, currency: string | null) {
  return `${currency ?? ""} ${amount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`.trim();
}

export function formatDateTime(value: string | null | undefined) {
  if (!value) return "";
  const date = new Date(value.replace(" ", "T"));
  return date.toLocaleString(undefined, { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

export function formatDate(value: string | null | undefined) {
  if (!value) return "";
  return new Date(value.replace(" ", "T")).toLocaleDateString(undefined, { day: "2-digit", month: "short", year: "numeric" });
}

interface Progress {
  status: RequestStatus;
  current: number;
  total: number;
  /** People in the current level, and how many of them approved. */
  size: number;
  approved: number;
}

/** "Level 1 of 3 (1 of 2 approved)"; the number of levels once it is closed. */
export function progressLabel({ status, current, total, size, approved }: Progress) {
  if (status !== "Pending") return `${total} level${total === 1 ? "" : "s"}`;
  return `Level ${current} of ${total}${size > 1 ? ` (${approved} of ${size} approved)` : ""}`;
}
