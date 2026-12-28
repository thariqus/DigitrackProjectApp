import { useState } from "react";

import { cn } from "@/lib/utils";
import type { AdhocLog } from "@/types/adhoc";

import { formatDateTime } from "./shared";

const SHORT = 5;
const DOT: Record<string, string> = {
  Approved: "bg-brand-600", Rejected: "bg-brand-900", Cancelled: "bg-brand-900", Requested: "bg-brand-400", Resubmitted: "bg-brand-400",
};
/** For these actions the remark is what was changed (a person or a file), not something the actor wrote. */
const CHANGES = ["Approver Added", "Approver Removed", "Attachment Added", "Attachment Removed", "Signature Requested", "Signature Waived", "Reassigned"];

/** Every action across all rounds, newest first; the latest few until all are asked for. */
export function ApprovalHistory({ logs }: { logs: AdhocLog[] }) {
  const [all, setAll] = useState(false);
  const newest = [...logs].reverse();
  const rounds = new Set(logs.map((l) => l.round)).size;
  return (
    <div className="space-y-2">
      <ul>
        {(all ? newest : newest.slice(0, SHORT)).map((log) => {
          const isChange = CHANGES.includes(log.action);
          return (
            <li key={log.name} className="relative border-l border-brand-200 pb-3 pl-4 text-xs last:pb-0">
              <span className={cn("absolute -left-[4.5px] top-1 h-2 w-2 rounded-full ring-2 ring-white", DOT[log.action] ?? "bg-brand-200")} />
              <div className="break-words">
                <span className="font-medium">{log.action}</span>
                {isChange && log.remarks && <span>: {log.remarks}</span>}
              </div>
              <div className="text-muted-foreground">
                {log.actor_name}
                {log.on_behalf_of && ` for ${log.on_behalf_of}`} · {formatDateTime(log.action_on)}
                {rounds > 1 && ` · round ${log.round}`}
              </div>
              {!isChange && log.remarks && <p className="mt-1 whitespace-pre-wrap rounded border border-brand-100 bg-white px-2 py-1">{log.remarks}</p>}
            </li>
          );
        })}
      </ul>
      {newest.length > SHORT && (
        <button type="button" className="text-xs font-medium text-brand-600 hover:underline" onClick={() => setAll((v) => !v)}>
          {all ? "Show less" : `Show all ${newest.length}`}
        </button>
      )}
    </div>
  );
}
