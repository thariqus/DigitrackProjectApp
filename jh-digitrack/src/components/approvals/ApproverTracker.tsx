import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import type { AdhocApprover, AdhocRequest } from "@/types/adhoc";

import { groupByLevel, levelTitle } from "./levels";
import { formatDateTime } from "./shared";

const statusLine = (row: AdhocApprover) => {
  if (row.action_on) return `${row.signature ? "Signed and approved" : row.status} on ${formatDateTime(row.action_on)}`;
  return row.sign_required ? `${row.status} · must sign` : row.status;
};

/** Where the request is: one bar with a part per level, filling as its people approve. Hover or focus a part for the names. */
export function ApproverTracker({ request, onOpen }: { request: AdhocRequest; onOpen: () => void }) {
  const levels = groupByLevel(request.approvers);
  return (
    <ol aria-label="Approver tracker" className="flex min-w-0 flex-1 basis-60 gap-0.5">
      {levels.map(({ number, name, rows }, index) => {
        const rejected = rows.some((r) => r.status === "Rejected");
        const approved = rows.filter((r) => r.status === "Approved").length;
        return (
          <li key={number} className="min-w-0 flex-1" aria-current={request.status === "Pending" && request.current_level === number ? "step" : undefined}>
            <Tooltip>
              <TooltipTrigger asChild>
                {/* The padding makes the thin bar easy to point at. */}
                <button type="button" onClick={onOpen} aria-label={`${levelTitle(number, name)}: ${rows.map((r) => `${r.approver_name} ${statusLine(r)}`).join(", ")}. Show the approvers`}
                  className="group block w-full py-2.5 focus-visible:outline-none">
                  <span className={cn(
                    "block h-2.5 overflow-hidden bg-brand-200 transition group-hover:brightness-90 group-focus-visible:ring-2 group-focus-visible:ring-brand-400",
                    index === 0 && "rounded-l-full", index === levels.length - 1 && "rounded-r-full",
                  )}>
                    <span className={cn("block h-full", rejected ? "bg-brand-900" : "bg-brand-600")}
                      style={{ width: rejected ? "100%" : `${(approved / rows.length) * 100}%` }} />
                  </span>
                </button>
              </TooltipTrigger>
              <TooltipContent side="top">
                <p className="font-semibold">{levelTitle(number, name)}</p>
                {rows.map((row) => <p key={row.name}>{row.approver_name} – {statusLine(row)}</p>)}
              </TooltipContent>
            </Tooltip>
          </li>
        );
      })}
    </ol>
  );
}
