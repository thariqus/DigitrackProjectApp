import type { GoalStatus } from "@/hooks/goalplan";

// Same colours as the status badge: grey draft, amber pending, green approved, red rejected; empty = not started.
const STATUS_DOT: Record<GoalStatus, string> = {
  "Not Started": "border border-gray-300 bg-white",
  Draft: "bg-st-draft",
  "Pending Approval": "bg-st-pending",
  Approved: "bg-st-approved",
  Rejected: "bg-st-rejected",
};

export default function StatusDot({ status, className = "" }: { status?: GoalStatus; className?: string }) {
  if (!status) return null;
  return <span title={status} aria-label={status} className={`inline-block size-2.5 shrink-0 rounded-full ${STATUS_DOT[status]} ${className}`} />;
}
