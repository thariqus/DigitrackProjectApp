import { useEffect, useState } from "react";
import { Loader2, Send } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { useCreateRequest, useResubmitRequest } from "@/hooks/adhoc";
import type { AdhocRequest } from "@/types/adhoc";
import { errorMessage } from "@/utils/server-message";

import { ApproverChainEditor, type PickedApprover } from "./ApproverChainEditor";

interface RequestFormProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** A rejected request to resubmit; empty for a new request. */
  request?: AdhocRequest | null;
  onSaved: (name: string) => void;
}

const DEFAULT_CURRENCY = "AED";

/** New request, or resubmit a rejected one (starts a new round at level 1). */
export function RequestForm({ open, onOpenChange, request, onSaved }: RequestFormProps) {
  const [subject, setSubject] = useState("");
  const [description, setDescription] = useState("");
  const [hasAmount, setHasAmount] = useState(false);
  const [amount, setAmount] = useState("");
  const [currency, setCurrency] = useState(DEFAULT_CURRENCY);
  const [approvers, setApprovers] = useState<PickedApprover[]>([]);
  const [sortByHierarchy, setSortByHierarchy] = useState(false);
  const create = useCreateRequest();
  const resubmit = useResubmitRequest();
  const saving = create.isPending || resubmit.isPending;

  // Fill the form each time it opens: blank for new, the request's values for resubmit.
  useEffect(() => {
    if (!open) return;
    setSubject(request?.subject ?? "");
    setDescription(request?.description ?? "");
    setHasAmount(!!request?.has_amount);
    setAmount(request?.has_amount ? String(request.amount) : "");
    setCurrency(request?.currency || DEFAULT_CURRENCY);
    setApprovers(request?.approvers.map((a) => ({ employee: a.approver, full_name: a.approver_name })) ?? []);
    setSortByHierarchy(!!request?.sort_by_hierarchy);
  }, [open, request]);

  const amountValue = Number(amount);
  const problem =
    !subject.trim() ? "Enter a subject."
    : !description.trim() ? "Describe the request."
    : hasAmount && !(amountValue > 0) ? "Enter an amount greater than zero."
    : approvers.length === 0 ? "Add at least one approver."
    : null;

  const submit = () => {
    if (problem) {
      toast.error(problem);
      return;
    }
    const input = {
      subject: subject.trim(),
      description: description.trim(),
      has_amount: hasAmount,
      amount: hasAmount ? amountValue : null,
      currency: currency.trim().toUpperCase() || DEFAULT_CURRENCY,
      approvers: approvers.map((a) => a.employee),
      sort_by_hierarchy: sortByHierarchy,
    };
    const onSuccess = (data: AdhocRequest) => {
      toast.success(request ? `${data.name} resubmitted.` : `${data.name} sent to ${data.approvers[0]?.approver_name}.`);
      onSaved(data.name);
      onOpenChange(false);
    };
    const onError = (error: unknown) => toast.error(errorMessage(error, "Could not send the request."));
    if (request) resubmit.mutate({ name: request.name, input }, { onSuccess, onError });
    else create.mutate(input, { onSuccess, onError });
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !saving && onOpenChange(next)}>
      <DialogContent className="flex max-h-[90dvh] flex-col sm:max-w-2xl">
        <DialogHeader className="shrink-0">
          <DialogTitle>{request ? `Resubmit ${request.name}` : "New approval request"}</DialogTitle>
          <DialogDescription>
            {request
              ? "Change what was asked if needed. Approval starts again from level 1."
              : "Describe what you need and choose who approves it, level by level."}
          </DialogDescription>
        </DialogHeader>

        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto pr-1">
          <div className="grid shrink-0 gap-1.5">
            <Label htmlFor="adhoc-subject">Subject</Label>
            <Input id="adhoc-subject" value={subject} maxLength={140} onChange={(e) => setSubject(e.target.value)}
              placeholder="e.g. Purchase of a replacement laptop" />
          </div>
          <div className="grid shrink-0 gap-1.5">
            <Label htmlFor="adhoc-description">Description</Label>
            <Textarea id="adhoc-description" value={description} onChange={(e) => setDescription(e.target.value)}
              className="h-28 resize-none overflow-y-auto" placeholder="What do you need, and why?" />
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-3">
            <label className="flex items-center gap-2 text-sm font-medium">
              <Switch checked={hasAmount} onCheckedChange={setHasAmount} />
              Involves an amount
            </label>
            {hasAmount && (
              <div className="flex items-center gap-2">
                <Input aria-label="Currency" value={currency} maxLength={3} onChange={(e) => setCurrency(e.target.value)}
                  className="w-16 uppercase" />
                <Input aria-label="Amount" type="number" inputMode="decimal" min={0} step="0.01" value={amount}
                  placeholder="0" onFocus={(e) => e.target.select()} onChange={(e) => setAmount(e.target.value)}
                  className="w-40 [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none" />
              </div>
            )}
          </div>
          <div className="flex min-h-56 flex-1 flex-col gap-1.5">
            <Label>Approvers</Label>
            <ApproverChainEditor value={approvers} onChange={setApprovers}
              sortByHierarchy={sortByHierarchy} onSortByHierarchyChange={setSortByHierarchy} />
          </div>
        </div>

        <DialogFooter className="shrink-0">
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>Close</Button>
          <Button className="bg-[#972e26] text-white hover:bg-[#972e26]/90" onClick={submit} disabled={saving}>
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
            {request ? "Resubmit" : "Send for approval"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
