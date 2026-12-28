import { toast } from "sonner";

import { useAddApprovers, useRemoveApprover, useRemoveLevel, useSetMustSign } from "@/hooks/adhoc";
import type { AdhocRequest, EmployeeOption } from "@/types/adhoc";
import { errorMessage } from "@/utils/server-message";

import { ApprovalChain, type ChainActions } from "./ApprovalChain";
import { ApproverPicker } from "./ApproverPicker";

/** The levels with what I may change on them: add, remove, and who must sign. */
export function ApproverPanel({ request }: { request: AdhocRequest }) {
  const { name } = request;
  const addApprovers = useAddApprovers();
  const removeApprover = useRemoveApprover();
  const removeLevel = useRemoveLevel();
  const setMustSign = useSetMustSign();
  const fail = (fallback: string) => ({ onError: (e: unknown) => toast.error(errorMessage(e, fallback)) });

  // Everyone signs by default, but only when there is a file to sign.
  const sign = request.attachments.some((a) => a.pages > 0);
  const exclude = request.approvers.map((a) => a.approver);
  const add = (e: EmployeeOption, level?: number) => addApprovers.mutate(
    { name, approvers: [e.name], sign, level },
    { onSuccess: () => toast.success(`${e.full_name} added${level ? ` to level ${level}` : " in a new level"}.`), ...fail("Could not add the approver.") },
  );

  const actions: ChainActions = {
    busy: [addApprovers, removeApprover, removeLevel, setMustSign].some((m) => m.isPending),
    ...(request.can_set_must_sign && {
      onSetMustSign: (row, mustSign) => setMustSign.mutate({ name, rowName: row.name, mustSign }, fail("Could not change who must sign.")),
      onSetLevelSign: (level, mustSign) => setMustSign.mutate({ name, level: level.number, mustSign }, fail("Could not change who must sign.")),
    }),
    // Shown only for the people I may remove (can_remove).
    onRemove: (row) => removeApprover.mutate({ name, rowName: row.name }, fail("Could not remove the approver.")),
    onRemoveLevel: (level) => removeLevel.mutate({ name, level: level.number }, fail("Could not remove the level.")),
    ...(request.can_add_approvers && {
      addTo: (level) => (
        <ApproverPicker compact label="Add person" describe={`to level ${level.number}`} exclude={exclude} disabled={addApprovers.isPending} onPick={(e) => add(e, level.number)} />
      ),
    }),
  };

  return (
    <div>
      <ApprovalChain request={request} actions={actions} />
      {request.can_add_approvers && (
        <div className="mt-3 flex justify-center">
          <ApproverPicker label="Add level" exclude={exclude} disabled={addApprovers.isPending} onPick={(e) => add(e)} />
        </div>
      )}
    </div>
  );
}
