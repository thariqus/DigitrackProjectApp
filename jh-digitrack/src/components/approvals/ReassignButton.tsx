import { useState } from "react";
import { UserPlus } from "lucide-react";
import { toast } from "sonner";

import { useReassign } from "@/hooks/adhoc";
import type { AdhocApprover, AdhocRequest, EmployeeOption } from "@/types/adhoc";
import { errorMessage } from "@/utils/server-message";

import { ApproverPicker } from "./ApproverPicker";
import { ReasonDialog } from "./ReasonDialog";

const REASON: Record<AdhocApprover["status"], string> = {
  Approved: "Already approved", Rejected: "Already rejected", Pending: "Already an approver", Waiting: "Already an approver",
};

/** Hand my step to another employee, with a reason. People already on the request show why they cannot be chosen. */
export function ReassignButton({ request }: { request: AdhocRequest }) {
  const [picked, setPicked] = useState<EmployeeOption | null>(null);
  const reassign = useReassign();
  const blocked: Record<string, string> = { [request.requester]: "Raised this request" };
  request.approvers.forEach((a) => { blocked[a.approver] = REASON[a.status]; });

  const confirm = (reason: string) => picked && reassign.mutate({ name: request.name, employee: picked.name, remarks: reason }, {
    onSuccess: () => {
      toast.success(`Reassigned to ${picked.full_name}.`);
      setPicked(null);
    },
    onError: (e) => toast.error(errorMessage(e, "Could not reassign.")),
  });

  return (
    <>
      <ApproverPicker label="Reassign" exclude={[]} blocked={blocked} onPick={setPicked} disabled={reassign.isPending} />
      <ReasonDialog
        open={!!picked}
        onOpenChange={(open) => !open && setPicked(null)}
        title={`Reassign to ${picked?.full_name}?`}
        description={`${picked?.full_name} (${picked?.name}) will decide in your place. Everyone on the request can see your reason in the history.`}
        note="This action cannot be reverted."
        placeholder="Why are you reassigning this request?"
        confirmLabel="Reassign"
        icon={UserPlus}
        busy={reassign.isPending}
        onConfirm={confirm}
      />
    </>
  );
}
