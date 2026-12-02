import type { GoalStatus } from "@/hooks/goalplan";

// Goal status colours (index.css "st-" tokens), toned to the maroon theme.
const STATUS_STYLE: Record<GoalStatus, string> = {
  Draft: "bg-st-draft-soft text-st-draft",
  "Not Started": "bg-st-draft-soft text-st-draft",
  "Pending Approval": "bg-st-pending-soft text-st-pending",
  Approved: "bg-st-approved-soft text-st-approved",
  Rejected: "bg-st-rejected-soft text-st-rejected",
};

export default function StatusBadge({ status }: { status: GoalStatus }) {
  return (
    <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-theme-xs font-medium ${STATUS_STYLE[status] ?? STATUS_STYLE.Draft}`}>
      {status === "Pending Approval" ? "Pending" : status}
    </span>
  );
}
