import { useState } from "react";
import { Ban, Check, Download, FileSpreadsheet, FileText, Loader2, PenLine, RotateCcw, X } from "lucide-react";
import { toast } from "sonner";

import ConfirmationDialog from "@/components/ConfirmationDialog";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { downloadApprovals, downloadRequestPdf, useActOnRequest, useAddApprovers, useAdhocRequest, useCancelRequest, useRemoveApprover } from "@/hooks/adhoc";
import type { AdhocAttachment, AdhocRequest } from "@/types/adhoc";
import { errorMessage } from "@/utils/server-message";

import { ApprovalChain, ApprovalHistory } from "./ApprovalChain";
import { ApproverPicker } from "./ApproverPicker";
import { InlinePreview, PreviewDialog } from "./AttachmentPreview";
import { AttachmentList } from "./Attachments";
import { ReassignButton } from "./ReassignButton";
import { SignDialog } from "./SignDialog";
import { formatAmount, formatDateTime, progressLabel, StatusBadge } from "./shared";

interface RequestDetailProps {
  name: string;
  onClose: () => void;
  onResubmit: (request: AdhocRequest) => void;
}

/** One request: what was asked, the approval chain, the actions open to me, and the history. */
export function RequestDetail({ name, onClose, onResubmit }: RequestDetailProps) {
  const { data: request, isLoading, isError, error } = useAdhocRequest(name);
  const [confirmCancel, setConfirmCancel] = useState(false);
  /** null: follow the request, so a new approver signs when the others do. */
  const [newMustSign, setNewMustSign] = useState<boolean | null>(null);
  const [previewed, setPreviewed] = useState<string | null>(null);
  const [viewing, setViewing] = useState<AdhocAttachment | null>(null);
  const addApprovers = useAddApprovers();
  const removeApprover = useRemoveApprover();
  const cancel = useCancelRequest();

  if (isLoading) return <Skeleton className="h-full min-h-60 w-full" />;
  if (isError || !request) {
    return <p className="p-4 text-sm text-[#972e26]">{errorMessage(error, "Could not open this request.")}</p>;
  }

  const preview = request.attachments.find((a) => a.name === previewed) ?? request.attachments.find((a) => a.pages > 0) ?? request.attachments[0];
  const canAskToSign = request.attachments.some((a) => a.pages > 0);
  const mustSign = canAskToSign && (newMustSign ?? !!request.signature_required);

  const fail = (fallback: string) => (e: unknown) => toast.error(errorMessage(e, fallback));
  const downloadPdf = () => downloadRequestPdf(name).catch(fail("Could not create the PDF."));
  const downloadExcel = () => downloadApprovals({ name }).catch(fail("Could not download the request."));

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 items-start gap-2 border-b p-4">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <span className="font-mono">{request.name}</span>
            <StatusBadge status={request.status} />
            {request.round > 1 && <span>Round {request.round}</span>}
          </div>
          <h2 className="mt-1 truncate text-lg font-semibold">{request.subject}</h2>
        </div>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon" aria-label="Download request"><Download className="h-4 w-4" /></Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={downloadPdf}><FileText className="h-4 w-4" /> Download PDF</DropdownMenuItem>
            <DropdownMenuItem onSelect={downloadExcel}><FileSpreadsheet className="h-4 w-4" /> Download Excel</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <Button variant="ghost" size="icon" aria-label="Close" onClick={onClose}><X className="h-4 w-4" /></Button>
      </div>

      <div className="grid min-h-0 flex-1 overflow-y-auto lg:grid-cols-[minmax(0,1fr)_minmax(320px,40%)] lg:overflow-hidden">
        <div className="flex flex-col gap-5 p-4 lg:min-h-0 lg:overflow-y-auto [&>*]:shrink-0">
          <RequestFacts request={request} />
          <section className="space-y-1.5">
            <h3 className="text-sm font-semibold">Description</h3>
            <p className="max-h-72 overflow-y-auto whitespace-pre-wrap rounded-md border bg-slate-50/60 p-3 text-sm">
              {request.description}
            </p>
          </section>

          <AttachmentList name={request.name} attachments={request.attachments} canAttach={request.can_attach}
            selected={preview?.name} onSelect={(f) => setPreviewed(f.name)} onView={setViewing} />
          {request.is_requester && request.status === "Pending" && !request.can_attach && (
            <p className="text-xs text-muted-foreground">Files are locked because an approver has already approved.</p>
          )}

          {request.can_act && <ActBox request={request} />}
          {!!request.signature_required && !request.can_act && request.status === "Pending" && (
            <p className="flex items-center gap-1.5 text-xs text-muted-foreground"><PenLine className="h-3.5 w-3.5" /> Approvers marked to sign do so when they approve.</p>
          )}
          {preview && <InlinePreview request={request} file={preview} onExpand={() => setViewing(preview)} />}
        </div>

        <aside className="space-y-5 border-t p-4 lg:min-h-0 lg:overflow-y-auto lg:border-t-0 lg:border-l">
          <section className="space-y-3">
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-semibold">Approvers</h3>
              {!!request.sort_by_hierarchy && <span className="text-xs text-muted-foreground">sorted by hierarchy</span>}
              {request.can_add_approvers && (
                <div className="ml-auto flex items-center gap-3">
                  {canAskToSign && (
                    <label className="flex items-center gap-1.5 text-xs">
                      <input type="checkbox" className="accent-[#972e26]" checked={mustSign} onChange={(e) => setNewMustSign(e.target.checked)} />
                      Must sign
                    </label>
                  )}
                  <ApproverPicker
                    label={request.approval_mode === "Parallel" ? "Add approver" : "Add level"}
                    exclude={request.approvers.map((a) => a.approver)}
                    disabled={addApprovers.isPending}
                    onPick={(e) => addApprovers.mutate(
                      { name, approvers: [e.name], signers: mustSign ? [e.name] : [] },
                      { onSuccess: () => toast.success(`${e.full_name} added.`), onError: fail("Could not add the approver.") },
                    )}
                  />
                </div>
              )}
            </div>
            <ApprovalChain
              request={request}
              removing={removeApprover.isPending}
              onRemove={request.can_remove_approvers
                ? (row) => removeApprover.mutate({ name, rowName: row.name }, { onError: fail("Could not remove the approver.") })
                : undefined}
            />
          </section>

          <section className="space-y-3 border-t pt-4">
            <h3 className="text-sm font-semibold">Timeline</h3>
            <ApprovalHistory logs={request.logs} />
          </section>
        </aside>
      </div>

      {(request.can_resubmit || request.can_cancel) && (
        <div className="flex shrink-0 justify-end gap-2 border-t p-3">
          {request.can_cancel && (
            <Button variant="outline" size="sm" onClick={() => setConfirmCancel(true)} disabled={cancel.isPending}>
              <Ban className="h-4 w-4" /> Cancel request
            </Button>
          )}
          {request.can_resubmit && (
            <Button size="sm" className="bg-[#972e26] text-white hover:bg-[#972e26]/90" onClick={() => onResubmit(request)}>
              <RotateCcw className="h-4 w-4" /> Edit and resubmit
            </Button>
          )}
        </div>
      )}

      <PreviewDialog request={request} file={viewing} onClose={() => setViewing(null)} />
      <ConfirmationDialog
        open={confirmCancel}
        onOpenChange={setConfirmCancel}
        title={`Cancel ${request.name}?`}
        message="Approvers will no longer be able to act on it. This cannot be undone."
        onConfirm={() => cancel.mutate({ name, remarks: "" }, { onError: fail("Could not cancel the request.") })}
      />
    </div>
  );
}

/** Approve or reject at my level. A reason is required to reject; signing requests open Review and sign. */
function ActBox({ request }: { request: AdhocRequest }) {
  const [remarks, setRemarks] = useState("");
  const [signing, setSigning] = useState(false);
  const act = useActOnRequest();
  const mine = request.approvers.find((a) => a.name === request.my_turn);
  const needsSignature = !!mine?.sign_required;

  const run = (action: "approve" | "reject") => {
    if (action === "reject" && !remarks.trim()) {
      toast.error("Give a reason for the rejection.");
      return;
    }
    act.mutate(
      { name: request.name, action, remarks: remarks.trim() },
      {
        onSuccess: () => {
          setRemarks("");
          toast.success(action === "approve" ? "Approved." : "Rejected.");
        },
        onError: (e) => toast.error(errorMessage(e, "Could not save your decision.")),
      },
    );
  };

  return (
    <section className="space-y-2 rounded-md border border-amber-200 bg-amber-50/50 p-3">
      <h3 className="text-sm font-semibold">
        Your decision{request.approval_mode !== "Parallel" && ` · Level ${mine?.level}`}
        {needsSignature && <span className="ml-2 text-xs font-normal text-muted-foreground">signature required</span>}
      </h3>
      <Textarea value={remarks} onChange={(e) => setRemarks(e.target.value)} placeholder="Remarks (required to reject)"
        className="h-20 resize-none overflow-y-auto bg-white" />
      <div className="flex justify-end gap-2">
        <div className="mr-auto"><ReassignButton request={request} remarks={remarks.trim()} disabled={act.isPending} /></div>
        <Button variant="outline" size="sm" onClick={() => run("reject")} disabled={act.isPending}>
          <X className="h-4 w-4" /> Reject
        </Button>
        {needsSignature ? (
          <Button size="sm" className="bg-[#972e26] text-white hover:bg-[#972e26]/90" onClick={() => setSigning(true)}>
            <PenLine className="h-4 w-4" /> Review and sign
          </Button>
        ) : (
          <Button size="sm" className="bg-[#972e26] text-white hover:bg-[#972e26]/90" onClick={() => run("approve")} disabled={act.isPending}>
            {act.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />} Approve
          </Button>
        )}
      </div>
      {needsSignature && (
        <SignDialog request={request} open={signing} onOpenChange={setSigning} initialRemarks={remarks} onDone={() => setRemarks("")} />
      )}
    </section>
  );
}

/** The request at a glance, two label/value pairs per row like the Project Items detail. */
function RequestFacts({ request }: { request: AdhocRequest }) {
  const signers = request.approvers.filter((a) => a.sign_required).length;
  const facts: [string, React.ReactNode][] = [
    ["Requested by", `${request.requester_name} (${request.requester})`],
    ["Requested on", formatDateTime(request.requested_on)],
    ...(request.has_amount
      ? [["Amount", <span className="font-semibold tabular-nums">{formatAmount(request.amount, request.currency)}</span>] as [string, React.ReactNode]]
      : []),
    ["Progress", progressLabel({
      status: request.status, mode: request.approval_mode, current: request.current_level,
      approved: request.approvers.filter((a) => a.status === "Approved").length, total: request.approvers.length,
    })],
    ["Approval order", request.approval_mode === "Parallel" ? "All together" : request.sort_by_hierarchy ? "One by one, by hierarchy" : "One by one"],
    ["Signing", signers ? `${signers} of ${request.approvers.length} approvers sign` : "Not needed"],
    ...(request.round > 1 ? [["Round", String(request.round)] as [string, React.ReactNode]] : []),
  ];
  return (
    <dl className="grid grid-cols-[120px_minmax(0,1fr)] gap-x-4 gap-y-2 text-sm xl:grid-cols-[120px_minmax(0,1fr)_120px_minmax(0,1fr)]">
      {facts.map(([label, value]) => (
        <div key={label} className="contents">
          <dt className="text-muted-foreground">{label}</dt>
          <dd className="min-w-0 break-words">{value}</dd>
        </div>
      ))}
    </dl>
  );
}
