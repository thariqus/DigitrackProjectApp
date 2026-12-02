import { Pin } from "lucide-react";
import type { GoalStatus } from "@/hooks/goalplan";

// The manager's decision comment, pinned above the yearly goals.
export default function PinnedComment({ status, comment, by }: { status: GoalStatus; comment?: string | null; by?: string | null }) {
  if (!comment || (status !== "Approved" && status !== "Rejected")) return null;
  const approved = status === "Approved";
  return (
    <div className={`flex shrink-0 gap-2 rounded-md border-l-4 px-3 py-2 ${approved ? "border-st-approved-line bg-st-approved-soft" : "border-st-rejected-line bg-st-rejected-soft"}`}>
      <Pin className={`mt-0.5 size-4 shrink-0 ${approved ? "text-st-approved" : "text-st-rejected"}`} />
      <div className="min-w-0">
        <p className="text-xs font-semibold text-gray-700">
          Manager comment · {approved ? "Approved" : "Rejected"}{by ? ` by ${by}` : ""}
        </p>
        <p className="mt-0.5 whitespace-pre-wrap break-words text-sm text-gray-800">{comment}</p>
      </div>
    </div>
  );
}
