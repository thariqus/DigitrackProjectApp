import { cn } from "@/lib/utils";
import type { ApprovalMode, ApproverStatus, RequestStatus } from "@/types/adhoc";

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

export const STATUS_DOT: Record<RequestStatus | ApproverStatus, string> = {
  Pending: "bg-amber-500",
  Waiting: "bg-slate-300",
  Approved: "bg-emerald-600",
  Rejected: "bg-[#972e26]",
  Cancelled: "bg-slate-400",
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
  mode: ApprovalMode | null;
  current: number;
  approved: number;
  total: number;
}

/** "Level 2 of 4" (sequential) or "1 of 4 approved" (parallel); the number of approvers once it is closed. */
export function progressLabel({ status, mode, current, approved, total }: Progress) {
  if (mode === "Parallel") return status === "Pending" ? `${approved} of ${total} approved` : `${total} approver${total === 1 ? "" : "s"}`;
  if (status === "Pending") return `Level ${current} of ${total}`;
  return `${total} level${total === 1 ? "" : "s"}`;
}

/** The hierarchy position in words: 0 is the top of the chain. */
export function rankLabel(rank: number | null) {
  if (rank === null) return "Not in hierarchy";
  return rank === 0 ? "Top of chain" : `Tier ${rank}`;
}
