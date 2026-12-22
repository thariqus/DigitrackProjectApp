import { useEffect, useRef, useState } from "react";
import { Loader2, Send, X } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Sheet, SheetClose, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { uploadDraft, useCreateRequest, useResubmitRequest } from "@/hooks/adhoc";
import type { AdhocRequest, AdhocTemplate, ApprovalMode, RequestInput } from "@/types/adhoc";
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

const MODES: { id: ApprovalMode; label: string; hint: string }[] = [
  { id: "Sequential", label: "One by one", hint: "Each approver is asked after the one before approves." },
  { id: "Parallel", label: "All together", hint: "Everyone is asked at once and acts in any order. All must approve." },
];

interface FormValues {
  mode: ApprovalMode;
  subject: string;
  description: string;
  hasAmount: boolean;
  amount: string;
  currency: string;
  approvers: PickedApprover[];
  sortByHierarchy: boolean;
  /** "Approvers must sign": the pens show, and new approvers are marked to sign. */
  signing: boolean;
}

const BLANK: FormValues = {
  mode: "Sequential",
  subject: "", description: "", hasAmount: false, amount: "", currency: DEFAULT_CURRENCY, approvers: [], sortByHierarchy: false,
  signing: false,
};

const fromRequest = (r: AdhocRequest): FormValues => ({
  mode: r.approval_mode || "Sequential",
  subject: r.subject,
  description: r.description,
  hasAmount: !!r.has_amount,
  amount: r.has_amount ? String(r.amount) : "",
  currency: r.currency || DEFAULT_CURRENCY,
  approvers: r.approvers.map((a) => ({ employee: a.approver, full_name: a.approver_name, sign: !!a.sign_required })),
  sortByHierarchy: !!r.sort_by_hierarchy,
  signing: r.approvers.some((a) => a.sign_required),
});

const fromTemplate = (t: AdhocTemplate): FormValues => ({
  mode: t.approval_mode,
  subject: t.subject,
  description: t.description,
  hasAmount: !!t.has_amount,
  amount: t.has_amount && t.amount ? String(t.amount) : "",
  currency: t.currency || DEFAULT_CURRENCY,
  approvers: t.approvers,
  sortByHierarchy: !!t.sort_by_hierarchy,
  signing: t.approvers.some((a) => a.sign),
});

const toInput = (v: FormValues): RequestInput => ({
  subject: v.subject.trim(),
  description: v.description.trim(),
  has_amount: v.hasAmount,
  amount: v.hasAmount ? Number(v.amount) : null,
  currency: v.currency.trim().toUpperCase() || DEFAULT_CURRENCY,
  approvers: v.approvers.map((a) => a.employee),
  sort_by_hierarchy: v.mode === "Sequential" && v.sortByHierarchy,
  approval_mode: v.mode,
  signers: v.signing ? v.approvers.filter((a) => a.sign).map((a) => a.employee) : [],
});

/** Why signing cannot start: signatures go on PDFs only, so other files do not count. */
function signingProblem(pdfCount: number, others: string[]) {
  if (pdfCount) return null;
  if (!others.length) return "Approvers must sign: attach the PDF they should sign.";
  return `Approvers sign on a PDF, and ${others.join(", ")} ${others.length > 1 ? "are not PDFs" : "is not a PDF"}. Attach a PDF, or turn off Approvers must sign.`;
}

function problemOf(v: FormValues, pdfCount: number, others: string[]) {
  if (!v.subject.trim()) return "Enter a subject.";
  if (!v.description.trim()) return "Describe the request.";
  if (v.hasAmount && !(Number(v.amount) > 0)) return "Enter an amount greater than zero.";
  if (!v.approvers.length) return "Add at least one approver.";
  if (v.signing && !pdfCount) return signingProblem(pdfCount, others);
  if (v.signing && !v.approvers.some((a) => a.sign)) return "Mark at least one approver with the pen, or turn off Approvers must sign.";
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
  // With signing on, every approver starts marked to sign; the requester can unmark some.
  const toggleSigning = (signing: boolean) =>
    setValues((v) => ({ ...v, signing, approvers: v.approvers.map((a) => ({ ...a, sign: signing })) }));
  const setApprovers = (next: PickedApprover[]) =>
    setValues((v) => {
      const known = new Set(v.approvers.map((a) => a.employee));
      return { ...v, approvers: next.map((a) => (known.has(a.employee) ? a : { ...a, sign: v.signing })) };
    });
  // Files already on a resubmitted request count too.
  const pdfCount = files.filter((f) => f.name.toLowerCase().endsWith(".pdf")).length + (request?.attachments.filter((a) => a.pages > 0).length ?? 0);
  // Files that cannot carry a signature: chosen files that are not PDFs, and attached ones that do not open as a PDF.
  const otherFiles = [
    ...files.filter((f) => !f.name.toLowerCase().endsWith(".pdf")).map((f) => f.name),
    ...(request?.attachments.filter((a) => !a.pages).map((a) => a.file_name) ?? []),
  ];
  // Uploaded files, so sending again after an error does not upload them twice.
  const uploaded = useRef(new Map<File, string>());
  // On a resubmit, whoever approved or rejected in the last round stays on the request.
  const actedApprovers = (request?.approvers ?? [])
    .filter((a) => a.status === "Approved" || a.status === "Rejected")
    .map((a) => a.approver);

  // Fill the form each time it opens: blank for new, the request's values for resubmit.
  useEffect(() => {
    if (!open) return;
    setValues(request ? fromRequest(request) : BLANK);
    setFiles([]);
    uploaded.current.clear();
    setTemplate("");
  }, [open, request]);

  const applyTemplate = (t: AdhocTemplate) => {
    setValues(fromTemplate(t));
    setTemplate(t.template_name);
    if (t.inactive_approvers.length) {
      toast.warning(`Left out approvers who are no longer active: ${t.inactive_approvers.join(", ")}.`);
    }
  };

  /** Uploads the files before the request is sent, so it never reaches an approver without them. */
  const uploadFiles = async () => {
    setUploading(true);
    try {
      for (const file of files) {
        if (!uploaded.current.has(file)) uploaded.current.set(file, await uploadDraft(file));
      }
      return files.map((file) => uploaded.current.get(file)!);
    } finally {
      setUploading(false);
    }
  };

  const finish = (saved: AdhocRequest) => {
    toast.success(request ? `${saved.name} resubmitted.` : `${saved.name} sent to ${saved.approval_mode === "Parallel" ? `${saved.approvers.length} approvers` : saved.approvers[0]?.approver_name}.`);
    onSaved(saved.name);
    onOpenChange(false);
  };

  const submit = async () => {
    const problem = problemOf(values, pdfCount, otherFiles);
    if (problem) return toast.error(problem);
    let uploads: string[];
    try {
      uploads = await uploadFiles();
    } catch (e) {
      return toast.error(`${(e as Error).message} The request was not sent.`);
    }
    const input = { ...toInput(values), files: uploads };
    const handlers = { onSuccess: finish, onError: (e: unknown) => toast.error(errorMessage(e, "Could not send the request.")) };
    if (request) resubmit.mutate({ name: request.name, input }, handlers);
    else create.mutate(input, handlers);
  };

  return (
    <Sheet open={open} onOpenChange={(next) => !saving && onOpenChange(next)}>
      <SheetContent className="w-full gap-0 px-5 sm:max-w-6xl" aria-describedby={undefined}>
        <SheetHeader className="shrink-0 flex-row items-start justify-between gap-3 border-b px-0 pb-3">
          <div className="min-w-0">
            <SheetTitle className="truncate text-xl font-semibold">{request ? `Resubmit ${request.name}` : "New request"}</SheetTitle>
            <p className="text-sm text-muted-foreground">
              {request
                ? "Change what was asked if needed. Approval starts again for everyone."
                : "Start from a template or fill it in, then choose who approves it, one by one or all together."}
            </p>
          </div>
          <SheetClose asChild>
            <Button variant="ghost" size="icon" aria-label="Close" disabled={saving}><X className="h-4 w-4" /></Button>
          </SheetClose>
        </SheetHeader>

        <div className="grid min-h-0 flex-1 gap-6 overflow-y-auto py-4 lg:grid-cols-[minmax(0,1fr)_minmax(360px,44%)] lg:overflow-hidden">
          <div className="flex min-h-0 flex-col gap-4 lg:overflow-y-auto lg:pr-1">
            {!request && <TemplatePicker onPick={applyTemplate} selected={template} />}
            <div className="grid gap-1.5">
              <Label htmlFor="adhoc-subject">Subject</Label>
              <Input id="adhoc-subject" value={values.subject} maxLength={140} onChange={(e) => set({ subject: e.target.value })}
                placeholder="e.g. Purchase of a replacement laptop" />
            </div>
            <div className="flex min-h-48 flex-1 flex-col gap-1.5">
              <Label htmlFor="adhoc-description">Description</Label>
              <Textarea id="adhoc-description" value={values.description} onChange={(e) => set({ description: e.target.value })}
                className="min-h-40 flex-1 resize-none overflow-y-auto [field-sizing:fixed]" placeholder="What do you need, and why?" />
            </div>
            <div className="flex flex-wrap items-center gap-3">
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
            <AttachmentChooser files={files} onChange={setFiles} />
            <div className="space-y-1">
              <label className="flex items-center gap-2 text-sm font-medium">
                <Switch checked={values.signing} onCheckedChange={toggleSigning} />
                Approvers must sign
              </label>
              {values.signing && (
                <p className={cn("text-xs", pdfCount ? "text-muted-foreground" : "text-[#972e26]")}>
                  {signingProblem(pdfCount, otherFiles) ?? "Approvers marked with the pen review the attachments and sign a PDF to approve."}
                </p>
              )}
            </div>
          </div>

          <section className="flex min-h-80 flex-col gap-2 lg:min-h-0 lg:border-l lg:pl-6">
            <h3 className="shrink-0 text-sm font-semibold">Approvers</h3>
            <div className="shrink-0 space-y-1">
              <div role="radiogroup" aria-label="Approval order" className="inline-flex rounded-md border p-0.5">
                {MODES.map((m) => (
                  <button key={m.id} type="button" role="radio" aria-checked={values.mode === m.id} onClick={() => set({ mode: m.id })}
                    className={cn("rounded px-3 py-1 text-sm", values.mode === m.id ? "bg-[#972e26] text-white" : "text-slate-600 hover:text-slate-900")}>
                    {m.label}
                  </button>
                ))}
              </div>
              <p className="text-xs text-muted-foreground">{MODES.find((m) => m.id === values.mode)!.hint}</p>
            </div>
            <ApproverChainEditor value={values.approvers} onChange={setApprovers} locked={actedApprovers}
              parallel={values.mode === "Parallel"} sortByHierarchy={values.mode === "Sequential" && values.sortByHierarchy} onSortByHierarchyChange={(sortByHierarchy) => set({ sortByHierarchy })}
              showSign={values.signing} />
          </section>
        </div>

        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t py-3">
          <SaveTemplateButton input={toInput(values)} defaultName={template} onSaved={(t) => setTemplate(t.template_name)} />
          <Button className="bg-[#972e26] text-white hover:bg-[#972e26]/90" onClick={submit} disabled={saving}>
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
            {uploading ? "Uploading files..." : request ? "Resubmit" : "Send for approval"}
          </Button>
        </div>
      </SheetContent>
    </Sheet>
  );
}
