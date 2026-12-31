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
import { uploadDraft, useCreateRequest, useCurrencies, useResubmitRequest } from "@/hooks/adhoc";
import type { AdhocRequest, AdhocTemplate, RequestInput } from "@/types/adhoc";
import { errorMessage } from "@/utils/server-message";

import { AttachmentChooser } from "./Attachments";
import { LevelEditor } from "./LevelEditor";
import { everyone, groupByLevel, newLevel, toLevelInput, type DraftLevel } from "./levels";
import { SaveTemplateButton, TemplatePicker } from "./TemplateControls";
import { useCloseGuard } from "./useCloseGuard";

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
  levels: DraftLevel[];
}

const blank = (): FormValues => ({
  subject: "", description: "", hasAmount: false, amount: "", currency: DEFAULT_CURRENCY, levels: [newLevel()],
});

const fromRequest = (r: AdhocRequest): FormValues => ({
  subject: r.subject,
  description: r.description,
  hasAmount: !!r.has_amount,
  amount: r.has_amount ? String(r.amount) : "",
  currency: r.currency || DEFAULT_CURRENCY,
  levels: groupByLevel(r.approvers).map((l) =>
    newLevel(l.rows.map((a) => ({ employee: a.approver, full_name: a.approver_name, sign: !!a.sign_required })), l.name)),
});

const fromTemplate = (t: AdhocTemplate): FormValues => ({
  subject: t.subject,
  description: t.description,
  hasAmount: !!t.has_amount,
  amount: t.has_amount && t.amount ? String(t.amount) : "",
  currency: t.currency || DEFAULT_CURRENCY,
  levels: t.levels.length ? t.levels.map((l) => newLevel(l.approvers, l.name)) : [newLevel()],
});

const toInput = (v: FormValues): RequestInput => ({
  subject: v.subject.trim(),
  description: v.description.trim(),
  has_amount: v.hasAmount,
  amount: v.hasAmount ? Number(v.amount) : null,
  currency: v.currency.trim().toUpperCase() || DEFAULT_CURRENCY,
  levels: toLevelInput(v.levels),
});

/** Why signing cannot start: other files (CSV, PowerPoint) do not count. */
function signingProblem(pdfCount: number, others: string[]) {
  if (pdfCount) return null;
  if (!others.length) return "Approvers sign by default: attach the PDF, Word, Excel, PNG or JPEG file to sign, or switch off signing with the pen.";
  return `Approvers sign on a PDF, Word, Excel, PNG or JPEG file, and ${others.join(", ")} cannot be signed. Attach one of those, or do not ask anyone to sign.`;
}

/** Files approvers can sign on; Word, Excel and image files are shown to them as PDF pages. */
const SIGNABLE = /\.(pdf|docx?|xlsx?|png|jpe?g)$/i;

function problemOf(v: FormValues, pdfCount: number, others: string[], currencies: string[]) {
  if (!v.subject.trim()) return "Enter a subject.";
  if (!v.description.trim()) return "Describe the request.";
  if (v.hasAmount && !(Number(v.amount) > 0)) return "Enter an amount greater than zero.";
  const currency = v.currency.trim().toUpperCase() || DEFAULT_CURRENCY;
  if (v.hasAmount && currencies.length && !currencies.includes(currency)) return `${currency} is not a currency code. Choose one from the list, e.g. AED or USD.`;
  if (!everyone(v.levels).length) return "Add at least one approver.";
  const empty = v.levels.findIndex((l) => !l.approvers.length);
  if (empty >= 0) return `Level ${empty + 1} has no approvers. Add someone, or remove the level.`;
  if (everyone(v.levels).some((a) => a.sign)) return signingProblem(pdfCount, others);
  return null;
}

/** New request (optionally from a template), or resubmit a rejected one (starts again at level 1). */
export function RequestForm({ open, onOpenChange, request, onSaved }: RequestFormProps) {
  const [values, setValues] = useState<FormValues>(blank);
  const [files, setFiles] = useState<File[]>([]);
  const [removed, setRemoved] = useState<string[]>([]);
  const [notifyApprovers, setNotifyApprovers] = useState(false);
  // The form as it was opened, to tell whether anything was typed.
  const [opened, setOpened] = useState("");
  const [template, setTemplate] = useState<string>("");
  const [uploading, setUploading] = useState(false);
  const create = useCreateRequest();
  const resubmit = useResubmitRequest();
  const saving = create.isPending || resubmit.isPending || uploading;
  const set = (patch: Partial<FormValues>) => setValues((v) => ({ ...v, ...patch }));
  const signing = everyone(values.levels).some((a) => a.sign);
  const { data: currencies = [] } = useCurrencies(open && values.hasAmount);
  // Files already on a resubmitted request count too, unless they are left out.
  const attached = request?.attachments.filter((a) => !removed.includes(a.name)) ?? [];
  const pdfCount = files.filter((f) => SIGNABLE.test(f.name)).length + attached.filter((a) => a.pages > 0).length;
  // Files that cannot carry a signature: chosen files of other types, and attached ones that do not open.
  const otherFiles = [
    ...files.filter((f) => !SIGNABLE.test(f.name)).map((f) => f.name),
    ...attached.filter((a) => !a.pages).map((a) => a.file_name),
  ];
  // Uploaded files, so sending again after an error does not upload them twice.
  const uploaded = useRef(new Map<File, string>());

  // Fill the form each time it opens: blank for new, the request's values for resubmit.
  useEffect(() => {
    if (!open) return;
    const start = request ? fromRequest(request) : blank();
    setValues(start);
    setOpened(JSON.stringify(toInput(start)));
    setFiles([]);
    setRemoved([]);
    setNotifyApprovers(!!request?.notify_approvers);
    uploaded.current.clear();
    setTemplate("");
  }, [open, request]);

  const dirty = files.length > 0 || removed.length > 0 || notifyApprovers !== !!request?.notify_approvers || JSON.stringify(toInput(values)) !== opened;
  const { requestClose, guard } = useCloseGuard({
    dirty, busy: saving, onOpenChange,
    title: "Close without sending?", message: "What you filled in will be lost.",
  });

  const applyTemplate = (t: AdhocTemplate) => {
    setValues(fromTemplate(t));
    setTemplate(t.template_name);
    if (t.inactive_approvers.length) {
      toast.warning(`Left out approvers who left or cannot open DigiSign: ${t.inactive_approvers.join(", ")}.`);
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
    toast.success(request ? `${saved.name} resubmitted.` : `${saved.name} sent to ${saved.approvers.filter((a) => a.status === "Pending").map((a) => a.approver_name).join(", ")}.`);
    onSaved(saved.name);
    onOpenChange(false);
  };

  const submit = async () => {
    const problem = problemOf(values, pdfCount, otherFiles, currencies);
    if (problem) return toast.error(problem);
    let uploads: string[];
    try {
      uploads = await uploadFiles();
    } catch (e) {
      return toast.error(`${(e as Error).message} The request was not sent.`);
    }
    const input = { ...toInput(values), files: uploads, removedFiles: removed, notifyApprovers };
    const handlers = { onSuccess: finish, onError: (e: unknown) => toast.error(errorMessage(e, "Could not send the request.")) };
    if (request) resubmit.mutate({ name: request.name, input }, handlers);
    else create.mutate(input, handlers);
  };

  return (
    <Sheet open={open} onOpenChange={requestClose}>
      <SheetContent className="w-full gap-0 px-5 sm:max-w-6xl" aria-describedby={undefined}>
        <SheetHeader className="shrink-0 flex-row items-start justify-between gap-3 border-b px-0 pb-3">
          <div className="min-w-0">
            <SheetTitle className="truncate text-xl font-semibold">{request ? `Resubmit ${request.name}` : "New request"}</SheetTitle>
            <p className="text-sm text-muted-foreground">
              {request
                ? "Change what was asked if needed. Approval starts again from level 1 for everyone."
                : "Start from a template or fill it in, then build the approval levels."}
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
            <div className="grid gap-1.5">
              <Label htmlFor="adhoc-description">Description</Label>
              <Textarea id="adhoc-description" value={values.description} onChange={(e) => set({ description: e.target.value })}
                className="h-24 min-h-0 resize-none overflow-y-auto [field-sizing:fixed]" placeholder="What do you need, and why?" />
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <label className="flex items-center gap-2 text-sm font-medium">
                <Switch checked={values.hasAmount} onCheckedChange={(hasAmount) => set({ hasAmount })} />
                Involves an amount
              </label>
              {values.hasAmount && (
                <div className="flex items-center gap-2">
                  <Input aria-label="Currency" list="adhoc-currencies" value={values.currency} maxLength={3} onChange={(e) => set({ currency: e.target.value.toUpperCase() })}
                    onFocus={(e) => e.target.select()} className="w-20 uppercase" />
                  <datalist id="adhoc-currencies">{currencies.map((c) => <option key={c} value={c} />)}</datalist>
                  <Input aria-label="Amount" type="number" inputMode="decimal" min={0} step="0.01" value={values.amount}
                    placeholder="0" onFocus={(e) => e.target.select()} onChange={(e) => set({ amount: e.target.value })}
                    className="w-40 [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none" />
                </div>
              )}
            </div>
            <AttachmentChooser files={files} onChange={setFiles} attached={attached} onRemoveAttached={(f) => setRemoved((r) => [...r, f.name])} />
            {signing && (
              <p className={cn("text-xs", pdfCount ? "text-muted-foreground" : "text-[#972e26]")}>
                {signingProblem(pdfCount, otherFiles) ?? "Approvers marked with the pen sign one of these files to approve."}
              </p>
            )}
          </div>

          <section className="flex min-h-80 flex-col gap-2 lg:min-h-0 lg:border-l lg:pl-6">
            <div className="shrink-0">
              <h3 className="text-sm font-semibold">Approval levels</h3>
              <p className="text-xs text-muted-foreground">People in a level are asked at the same time. The next level is asked once all of them approve.</p>
            </div>
            <LevelEditor value={values.levels} onChange={(levels) => set({ levels })} />
            <label className="flex shrink-0 cursor-pointer items-center gap-2 border-t pt-2 text-xs text-muted-foreground">
              <input type="checkbox" className="h-3 w-3 accent-[#972e26]" checked={notifyApprovers} onChange={(e) => setNotifyApprovers(e.target.checked)} />
              Email all approvers when the request is fully approved
            </label>
          </section>
        </div>

        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t py-3">
          <SaveTemplateButton input={toInput(values)} defaultName={template} onSaved={(t) => setTemplate(t.template_name)} />
          <Button className="bg-[#972e26] text-white hover:bg-[#972e26]/90" onClick={submit} disabled={saving}>
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
            {uploading ? "Uploading files..." : request ? "Resubmit" : "Send for approval"}
          </Button>
        </div>
        {guard}
      </SheetContent>
    </Sheet>
  );
}
