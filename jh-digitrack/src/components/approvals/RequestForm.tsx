import { useEffect, useState } from "react";
import { Loader2, Send } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { uploadAttachments, useCreateRequest, useResubmitRequest } from "@/hooks/adhoc";
import type { AdhocRequest, AdhocTemplate, RequestInput } from "@/types/adhoc";
import { errorMessage } from "@/utils/server-message";

import { ApproverChainEditor, type PickedApprover } from "./ApproverChainEditor";
import { AttachmentChooser } from "./Attachments";
import { SaveTemplateButton, TemplatePicker } from "./TemplateControls";

interface RequestFormProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** A rejected request to resubmit; empty for a new request. */
  request?: AdhocRequest | null;
  onSaved: (name: string) => void;
}

const DEFAULT_CURRENCY = "AED";

interface FormValues {
  subject: string;
  description: string;
  hasAmount: boolean;
  amount: string;
  currency: string;
  approvers: PickedApprover[];
  sortByHierarchy: boolean;
}

const BLANK: FormValues = {
  subject: "", description: "", hasAmount: false, amount: "", currency: DEFAULT_CURRENCY, approvers: [], sortByHierarchy: false,
};

const fromRequest = (r: AdhocRequest): FormValues => ({
  subject: r.subject,
  description: r.description,
  hasAmount: !!r.has_amount,
  amount: r.has_amount ? String(r.amount) : "",
  currency: r.currency || DEFAULT_CURRENCY,
  approvers: r.approvers.map((a) => ({ employee: a.approver, full_name: a.approver_name })),
  sortByHierarchy: !!r.sort_by_hierarchy,
});

const fromTemplate = (t: AdhocTemplate): FormValues => ({
  subject: t.subject,
  description: t.description,
  hasAmount: !!t.has_amount,
  amount: t.has_amount && t.amount ? String(t.amount) : "",
  currency: t.currency || DEFAULT_CURRENCY,
  approvers: t.approvers,
  sortByHierarchy: !!t.sort_by_hierarchy,
});

const toInput = (v: FormValues): RequestInput => ({
  subject: v.subject.trim(),
  description: v.description.trim(),
  has_amount: v.hasAmount,
  amount: v.hasAmount ? Number(v.amount) : null,
  currency: v.currency.trim().toUpperCase() || DEFAULT_CURRENCY,
  approvers: v.approvers.map((a) => a.employee),
  sort_by_hierarchy: v.sortByHierarchy,
});

function problemOf(v: FormValues) {
  if (!v.subject.trim()) return "Enter a subject.";
  if (!v.description.trim()) return "Describe the request.";
  if (v.hasAmount && !(Number(v.amount) > 0)) return "Enter an amount greater than zero.";
  if (!v.approvers.length) return "Add at least one approver.";
  return null;
}

/** New request (optionally from a template), or resubmit a rejected one (starts again at level 1). */
export function RequestForm({ open, onOpenChange, request, onSaved }: RequestFormProps) {
  const [values, setValues] = useState<FormValues>(BLANK);
  const [files, setFiles] = useState<File[]>([]);
  const [template, setTemplate] = useState<string>("");
  const [uploading, setUploading] = useState(false);
  const create = useCreateRequest();
  const resubmit = useResubmitRequest();
  const saving = create.isPending || resubmit.isPending || uploading;
  const set = (patch: Partial<FormValues>) => setValues((v) => ({ ...v, ...patch }));
  // On a resubmit, whoever approved or rejected in the last round stays on the request.
  const actedApprovers = (request?.approvers ?? [])
    .filter((a) => a.status === "Approved" || a.status === "Rejected")
    .map((a) => a.approver);

  // Fill the form each time it opens: blank for new, the request's values for resubmit.
  useEffect(() => {
    if (!open) return;
    setValues(request ? fromRequest(request) : BLANK);
    setFiles([]);
    setTemplate("");
  }, [open, request]);

  const applyTemplate = (t: AdhocTemplate) => {
    setValues(fromTemplate(t));
    setTemplate(t.template_name);
    if (t.inactive_approvers.length) {
      toast.warning(`Left out approvers who are no longer active: ${t.inactive_approvers.join(", ")}.`);
    }
  };

  const finish = async (saved: AdhocRequest) => {
    if (files.length) {
      setUploading(true);
      const failed = await uploadAttachments(saved.name, files);
      setUploading(false);
      failed.forEach((f) => toast.error(f));
    }
    toast.success(request ? `${saved.name} resubmitted.` : `${saved.name} sent to ${saved.approvers[0]?.approver_name}.`);
    onSaved(saved.name);
    onOpenChange(false);
  };

  const submit = () => {
    const problem = problemOf(values);
    if (problem) return toast.error(problem);
    const input = toInput(values);
    const handlers = { onSuccess: finish, onError: (e: unknown) => toast.error(errorMessage(e, "Could not send the request.")) };
    if (request) resubmit.mutate({ name: request.name, input }, handlers);
    else create.mutate(input, handlers);
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !saving && onOpenChange(next)}>
      <DialogContent className="flex max-h-[92dvh] flex-col sm:max-w-2xl">
        <DialogHeader className="shrink-0">
          <DialogTitle>{request ? `Resubmit ${request.name}` : "New approval request"}</DialogTitle>
          <DialogDescription>
            {request
              ? "Change what was asked if needed. Approval starts again from level 1."
              : "Start from a template or fill it in, then choose who approves it, level by level."}
          </DialogDescription>
        </DialogHeader>

        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto pr-1">
          {!request && (
            <div className="shrink-0">
              <TemplatePicker onPick={applyTemplate} selected={template} />
            </div>
          )}
          <div className="grid shrink-0 gap-1.5">
            <Label htmlFor="adhoc-subject">Subject</Label>
            <Input id="adhoc-subject" value={values.subject} maxLength={140} onChange={(e) => set({ subject: e.target.value })}
              placeholder="e.g. Purchase of a replacement laptop" />
          </div>
          <div className="grid shrink-0 gap-1.5">
            <Label htmlFor="adhoc-description">Description</Label>
            <Textarea id="adhoc-description" value={values.description} onChange={(e) => set({ description: e.target.value })}
              className="h-24 resize-none overflow-y-auto" placeholder="What do you need, and why?" />
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-3">
            <label className="flex items-center gap-2 text-sm font-medium">
              <Switch checked={values.hasAmount} onCheckedChange={(hasAmount) => set({ hasAmount })} />
              Involves an amount
            </label>
            {values.hasAmount && (
              <div className="flex items-center gap-2">
                <Input aria-label="Currency" value={values.currency} maxLength={3} onChange={(e) => set({ currency: e.target.value })}
                  className="w-16 uppercase" />
                <Input aria-label="Amount" type="number" inputMode="decimal" min={0} step="0.01" value={values.amount}
                  placeholder="0" onFocus={(e) => e.target.select()} onChange={(e) => set({ amount: e.target.value })}
                  className="w-40 [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none" />
              </div>
            )}
          </div>
          <div className="shrink-0">
            <AttachmentChooser files={files} onChange={setFiles} />
          </div>
          <div className="flex min-h-52 flex-1 flex-col gap-1.5">
            <Label>Approvers</Label>
            <ApproverChainEditor value={values.approvers} onChange={(approvers) => set({ approvers })} locked={actedApprovers}
              sortByHierarchy={values.sortByHierarchy} onSortByHierarchyChange={(sortByHierarchy) => set({ sortByHierarchy })} />
          </div>
        </div>

        <DialogFooter className="shrink-0 sm:justify-between">
          <SaveTemplateButton input={toInput(values)} defaultName={template} onSaved={(t) => setTemplate(t.template_name)} />
          <Button className="bg-[#972e26] text-white hover:bg-[#972e26]/90" onClick={submit} disabled={saving}>
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
            {uploading ? "Uploading files..." : request ? "Resubmit" : "Send for approval"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
