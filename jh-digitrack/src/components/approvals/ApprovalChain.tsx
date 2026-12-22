import { PenLine, Send, Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { AdhocApprover, AdhocLog, AdhocRequest } from "@/types/adhoc";

import { formatDateTime, rankLabel, STATUS_DOT, StatusBadge } from "./shared";

interface ApprovalChainProps {
  request: AdhocRequest;
  onRemove?: (row: AdhocApprover) => void;
  removing?: boolean;
}

const ACTION_WORD: Partial<Record<AdhocApprover["status"], string>> = { Approved: "Approved", Rejected: "Rejected" };

/**
 * The requester, then each level of the current round, top to bottom: when the request reached
 * each approver, when they acted, and their remarks.
 */
export function ApprovalChain({ request, onRemove, removing }: ApprovalChainProps) {
  const approvers = request.approvers;
  // Same rule as the server: only someone who has not acted, and never the last one left to act.
  const stillToAct = approvers.filter((a) => a.status === "Waiting" || a.status === "Pending").length;
  const removable = (row: AdhocApprover) => (row.status === "Waiting" || row.status === "Pending") && stillToAct > 1;
  return (
    <ol className="relative space-y-3">
      <li className="relative flex gap-3">
        <span className="absolute left-[11px] top-6 h-full w-px bg-slate-200" />
        <span className="relative z-10 mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#972e26] text-white">
          <Send className="h-3 w-3" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="text-sm font-medium">{request.requester_name}</div>
          <div className="text-xs text-muted-foreground">
            {request.requester} · Requested {formatDateTime(request.requested_on)}
            {request.round > 1 && ` · round ${request.round}`}
          </div>
        </div>
      </li>
      {approvers.map((row, index) => (
        <li key={row.name} className="relative flex gap-3">
          {index < approvers.length - 1 && <span className="absolute left-[11px] top-6 h-full w-px bg-slate-200" />}
          <span className={cn("relative z-10 mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold text-white", STATUS_DOT[row.status])}>
            {row.level}
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-medium">{row.approver_name}</span>
              <StatusBadge status={row.status} />
              {!!row.sign_required && !row.signature && (
                <span className="inline-flex items-center gap-1 text-xs text-[#972e26]"><PenLine className="h-3 w-3" /> Must sign</span>
              )}
              {onRemove && removable(row) && (
                <Button variant="ghost" size="icon" className="ml-auto h-6 w-6" aria-label={`Remove ${row.approver_name}`}
                  disabled={removing} onClick={() => onRemove(row)}>
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              )}
            </div>
            <div className="text-xs text-muted-foreground">
              {row.approver} · {rankLabel(row.rank)}
              {row.reassigned_from && ` · reassigned from ${row.reassigned_from}`}
            </div>
            {(row.received_on || row.action_on) && (
              <dl className="mt-0.5 grid grid-cols-[auto_1fr] gap-x-2 text-xs">
                {row.received_on && <><dt className="text-muted-foreground">Requested</dt><dd>{formatDateTime(row.received_on)}</dd></>}
                {row.action_on && <><dt className="text-muted-foreground">{ACTION_WORD[row.status] ?? "Actioned"}</dt><dd>{formatDateTime(row.action_on)}</dd></>}
              </dl>
            )}
            {row.signature && (
              <img src={row.signature} alt={`Signature of ${row.approver_name}`} className="mt-1 h-9 max-w-[180px] object-contain" />
            )}
            {row.remarks && <p className="mt-1 whitespace-pre-wrap rounded bg-slate-50 px-2 py-1 text-xs">{row.remarks}</p>}
          </div>
        </li>
      ))}
    </ol>
  );
}

/** Every action across all rounds, newest first. */
export function ApprovalHistory({ logs }: { logs: AdhocLog[] }) {
  return (
    <ul className="space-y-2">
      {[...logs].reverse().map((log) => (
        <li key={log.name} className="text-xs">
          <div className="flex flex-wrap gap-x-2">
            <span className="font-medium">{log.action}</span>
            {log.level > 0 && <span className="text-muted-foreground">Level {log.level}</span>}
            <span className="text-muted-foreground">Round {log.round}</span>
            <span className="ml-auto text-muted-foreground">{formatDateTime(log.action_on)}</span>
          </div>
          <div className="text-muted-foreground">
            {log.actor_name}
            {log.actor_employee && ` (${log.actor_employee})`}
            {log.on_behalf_of && ` for ${log.on_behalf_of}`}
          </div>
          {log.remarks && <p className="whitespace-pre-wrap">{log.remarks}</p>}
        </li>
      ))}
    </ul>
  );
}
