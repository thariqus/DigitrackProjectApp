import { toast } from "sonner";

import { useAddApprovers, useRemoveApprover, useRemoveLevel, useRenameLevel, useSetMustSign } from "@/hooks/adhoc";
import type { AdhocRequest, EmployeeOption } from "@/types/adhoc";
import { errorMessage } from "@/utils/server-message";

import { ApprovalChain, type ChainActions } from "./ApprovalChain";
import { ApproverPicker } from "./ApproverPicker";

/** The levels with what I may change on them: add, remove, rename, and who must sign. */
export function ApproverPanel({ request }: { request: AdhocRequest }) {
  const { name } = request;
  const addApprovers = useAddApprovers();
  const removeApprover = useRemoveApprover();
  const removeLevel = useRemoveLevel();
  const renameLevel = useRenameLevel();
  const setMustSign = useSetMustSign();
  const fail = (fallback: string) => ({ onError: (e: unknown) => toast.error(errorMessage(e, fallback)) });

  const exclude = request.approvers.map((a) => a.approver);
  const add = (e: EmployeeOption, level?: number) => addApprovers.mutate(
    { name, approvers: [e.name], level },
    { onSuccess: () => toast.success(`${e.full_name} added${level ? ` to level ${level}` : " in a new level"}.`), ...fail("Could not add the approver.") },
  );

  const actions: ChainActions = {
    busy: [addApprovers, removeApprover, removeLevel, renameLevel, setMustSign].some((m) => m.isPending),
    ...(request.can_set_must_sign && {
      onSetMustSign: (row, mustSign) => setMustSign.mutate({ name, rowName: row.name, mustSign }, fail("Could not change who must sign.")),
      onSetLevelSign: (level, mustSign) => setMustSign.mutate({ name, level: level.number, mustSign }, fail("Could not change who must sign.")),
      onRename: (level, levelName) => renameLevel.mutate({ name, level: level.number, levelName }, fail("Could not rename the level.")),
    }),
    ...(request.can_remove_approvers && {
      onRemove: (row) => removeApprover.mutate({ name, rowName: row.name }, fail("Could not remove the approver.")),
      onRemoveLevel: (level) => removeLevel.mutate({ name, level: level.number }, fail("Could not remove the level.")),
    }),
    ...(request.can_add_approvers && {
      addTo: (level) => (
        <ApproverPicker label="Add person" describe={`to level ${level.number}`} exclude={exclude} disabled={addApprovers.isPending} onPick={(e) => add(e, level.number)} />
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
