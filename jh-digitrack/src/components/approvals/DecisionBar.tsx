import { useState } from "react";
import { CheckCircle2, Clock, FileSearch, PenLine, XCircle } from "lucide-react";

import { Button } from "@/components/ui/button";
import { useCurrentJhUser } from "@/hooks/auth";
import { cn } from "@/lib/utils";
import type { AdhocApprover, AdhocRequest } from "@/types/adhoc";

import { groupByLevel } from "./levels";
import { ReassignButton } from "./ReassignButton";
import { ReviewDialog } from "./ReviewDialog";
import { formatDateTime } from "./shared";

/** The approver's place in the request, always in view under it: decide now, wait, or what I decided. */
export function DecisionBar({ request }: { request: AdhocRequest }) {
  const { data: me } = useCurrentJhUser();
  const turn = request.approvers.find((a) => a.name === request.my_turn);
  if (request.can_act && turn) return <DecisionForm key={turn.name} request={request} turn={turn} />;
  const mine = request.approvers.find((a) => a.approver === me?.name);
  return mine ? <MyStatus request={request} mine={mine} /> : null;
}

/** What the approver should know about signing, including a change the requester made after sending. */
function signingNote(request: AdhocRequest, turn: AdhocApprover) {
  const change = request.logs.filter((l) =>
    l.round === request.round && l.remarks === turn.approver_name && (l.action === "Signature Requested" || l.action === "Signature Waived")).at(-1);
  if (turn.sign_required) {
    return change ? `${request.requester_name} asked for your signature on ${formatDateTime(change.action_on)}.` : "Sign at least one document to approve.";
  }
  return change ? "Your signature is no longer needed. You can approve directly." : "No signature needed.";
}

/** Open the review page to approve, sign or reject; or hand the step to someone else. */
function DecisionForm({ request, turn }: { request: AdhocRequest; turn: AdhocApprover }) {
  const [reviewing, setReviewing] = useState(false);
  const { data: me } = useCurrentJhUser();
  const actsForSomeone = !!me && me.name !== turn.approver;
  return (
    <section aria-label="Your decision" className="shrink-0 space-y-2 border-t-2 border-t-[#972e26] bg-white p-4 shadow-[0_-4px_12px_rgba(0,0,0,0.05)]">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <h3 className="text-sm font-semibold">
          Your decision · Level {turn.level} of {groupByLevel(request.approvers).length}{turn.level_name && ` · ${turn.level_name}`}
        </h3>
        {actsForSomeone && <p className="text-xs font-medium text-[#972e26]">On behalf of {turn.approver_name}</p>}
        <p role="status" className={cn("flex items-center gap-1.5 text-xs", turn.sign_required ? "font-medium text-[#972e26]" : "text-muted-foreground")}>
          <PenLine className="h-3.5 w-3.5" /> {signingNote(request, turn)}
        </p>
      </div>
      <div className="flex flex-wrap justify-end gap-2">
        <ReassignButton request={request} />
        <Button size="sm" className="bg-[#972e26] text-white hover:bg-[#972e26]/90" onClick={() => setReviewing(true)}>
          <FileSearch className="h-4 w-4" /> Review
        </Button>
      </div>
      <ReviewDialog request={request} turn={turn} open={reviewing} onOpenChange={setReviewing} />
    </section>
  );
}

/** I am on the request but there is nothing for me to do now. */
function MyStatus({ request, mine }: { request: AdhocRequest; mine: AdhocApprover }) {
  const acted = mine.status === "Approved" || mine.status === "Rejected";
  if (!acted && request.status !== "Pending") return null;
  const Icon = mine.status === "Approved" ? CheckCircle2 : mine.status === "Rejected" ? XCircle : Clock;
  const now = request.approvers.filter((a) => a.status === "Pending").map((a) => a.approver_name).join(", ");
  const text = acted
    ? `You ${mine.signature ? "signed and " : ""}${mine.status.toLowerCase()} this on ${formatDateTime(mine.action_on)}.`
    : `You are level ${mine.level}. It is with ${now} now; you will get an email when it reaches you.`;
  return (
    <p role="status" className="flex shrink-0 items-center gap-2 border-t bg-white px-4 py-3 text-sm">
      <Icon className={cn("h-4 w-4 shrink-0", mine.status === "Approved" ? "text-emerald-600" : mine.status === "Rejected" ? "text-[#972e26]" : "text-slate-400")} />
      {text}
    </p>
  );
}
