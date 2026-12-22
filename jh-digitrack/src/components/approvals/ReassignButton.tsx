import { useState } from "react";
import { toast } from "sonner";

import ConfirmationDialog from "@/components/ConfirmationDialog";
import { useReassign } from "@/hooks/adhoc";
import type { AdhocApprover, AdhocRequest, EmployeeOption } from "@/types/adhoc";
import { errorMessage } from "@/utils/server-message";

import { ApproverPicker } from "./ApproverPicker";

const REASON: Record<AdhocApprover["status"], string> = {
  Approved: "Already approved", Rejected: "Already rejected", Pending: "Already an approver", Waiting: "Already an approver",
};

/** Hand my step to another employee. People already on the request show why they cannot be chosen. */
export function ReassignButton({ request, remarks, disabled }: { request: AdhocRequest; remarks: string; disabled?: boolean }) {
  const [picked, setPicked] = useState<EmployeeOption | null>(null);
  const reassign = useReassign();
  const blocked: Record<string, string> = { [request.requester]: "Raised this request" };
  request.approvers.forEach((a) => { blocked[a.approver] = REASON[a.status]; });

  const confirm = () => picked && reassign.mutate({ name: request.name, employee: picked.name, remarks }, {
    onSuccess: () => toast.success(`Reassigned to ${picked.full_name}.`),
    onError: (e) => toast.error(errorMessage(e, "Could not reassign.")),
  });

  return (
    <>
      <ApproverPicker label="Reassign" exclude={[]} blocked={blocked} onPick={setPicked} disabled={disabled || reassign.isPending} />
      <ConfirmationDialog
        open={!!picked}
        onOpenChange={(open) => !open && setPicked(null)}
        title={`Reassign to ${picked?.full_name}?`}
        message={`${picked?.full_name} (${picked?.name}) will decide in your place, and you can no longer act on this step.`}
        onConfirm={confirm}
      />
    </>
  );
}
