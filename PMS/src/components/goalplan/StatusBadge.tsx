import Badge from "@/components/ui/badge/Badge";
import type { GoalStatus } from "@/hooks/goalplan";

// Pending = amber, Approved = green, Rejected = red; anything else grey.
const STATUS_COLOR = {
  Draft: "light",
  "Not Started": "light",
  "Pending Approval": "warning",
  Approved: "success",
  Rejected: "error",
} as const;

export default function StatusBadge({ status }: { status: GoalStatus }) {
  return (
    <Badge size="sm" color={STATUS_COLOR[status] ?? "light"}>
      {status === "Pending Approval" ? "Pending" : status}
    </Badge>
  );
}
