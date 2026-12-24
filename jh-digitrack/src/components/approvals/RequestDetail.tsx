import { useRef, useState, type ReactNode } from "react";
import { Ban, Download, FileSpreadsheet, FileText, History, RotateCcw, Users, X, XCircle, type LucideIcon } from "lucide-react";
import { toast } from "sonner";

import ConfirmationDialog from "@/components/ConfirmationDialog";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { downloadApprovals, downloadRequestPdf, useAdhocRequest, useCancelRequest } from "@/hooks/adhoc";
import { cn } from "@/lib/utils";
import type { AdhocAttachment, AdhocRequest } from "@/types/adhoc";
import { errorMessage } from "@/utils/server-message";

import { ApprovalHistory } from "./ApprovalHistory";
import { ApproverPanel } from "./ApproverPanel";
import { ApproverTracker } from "./ApproverTracker";
import { InlinePreview, PreviewDialog } from "./AttachmentPreview";
import { AttachmentList } from "./Attachments";
import { DecisionBar } from "./DecisionBar";
import { groupByLevel, levelTitle } from "./levels";
import { formatAmount, formatDateTime, progressLabel, StatusBadge } from "./shared";

interface RequestDetailProps {
  name: string;
  onClose: () => void;
  onResubmit: (request: AdhocRequest) => void;
}

/** What the right side shows. */
type Panel = "preview" | "approvers" | "history";

/**
 * One request: what was asked and my decision on the left, the document on the right. The header
 * icons swap the document for the approver list or the timeline; the tracker stays under the left side.
 */
export function RequestDetail({ name, onClose, onResubmit }: RequestDetailProps) {
  const { data: request, isLoading, isError, error } = useAdhocRequest(name);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [previewed, setPreviewed] = useState<string | null>(null);
  const [viewing, setViewing] = useState<AdhocAttachment | null>(null);
  const [chosenPanel, setPanel] = useState<Panel>("preview");
  const side = useRef<HTMLElement>(null);
  const cancel = useCancelRequest();

  if (isLoading) return <Skeleton className="h-full min-h-60 w-full" />;
  // Keep showing the request through a failed refresh, unless I may no longer see it.
  if (!request || (isError && (error as { httpStatus?: number }).httpStatus === 403)) {
    return <p className="p-4 text-sm text-[#972e26]">{errorMessage(error, "Could not open this request.")}</p>;
  }

  const levels = groupByLevel(request.approvers);
  const preview = request.attachments.find((a) => a.name === previewed) ?? request.attachments.find((a) => a.pages > 0) ?? request.attachments[0];
  // Nothing to preview: the approvers take the place of the document.
  const panel: Panel = chosenPanel === "preview" && !preview ? "approvers" : chosenPanel;
  const show = (next: Panel) => {
    setPanel(next);
    side.current?.scrollIntoView({ block: "nearest" }); // on a phone the panel is below the details
  };
  const toggle = (next: Panel) => show(panel === next ? "preview" : next);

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
        <PanelButton label="Approvers" icon={Users} active={panel === "approvers"} onClick={() => toggle("approvers")} />
        <PanelButton label="History" icon={History} active={panel === "history"} onClick={() => toggle("history")} />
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

      <div className="grid min-h-0 flex-1 overflow-y-auto lg:grid-cols-[minmax(0,1fr)_440px] lg:overflow-hidden">
        <div className="flex flex-col lg:min-h-0">
          <div className="flex flex-1 flex-col gap-5 p-4 lg:min-h-0 lg:overflow-y-auto [&>*]:shrink-0">
            {request.status === "Rejected" && <RejectedNote request={request} />}
            <RequestFacts request={request} />
            <section className="space-y-1.5">
              <h3 className="text-sm font-semibold">Description</h3>
              <p className="max-h-72 overflow-y-auto whitespace-pre-wrap rounded-md border bg-slate-50/60 p-3 text-sm">
                {request.description}
              </p>
            </section>

            <AttachmentList name={request.name} attachments={request.attachments} canAttach={request.can_attach}
              selected={panel === "preview" ? preview?.name : undefined} onSelect={(f) => { setPreviewed(f.name); show("preview"); }} />
            {request.is_requester && request.status === "Pending" && !request.can_attach && (
              <p className="text-xs text-muted-foreground">Files are locked because an approver has already approved.</p>
            )}
          </div>
          <DecisionBar request={request} />
          <footer className="flex shrink-0 flex-wrap items-center gap-3 border-t px-4 py-2.5">
            <ApproverTracker request={request} onOpen={() => show("approvers")} />
            {request.can_cancel && (
              <Button variant="outline" size="sm" title="Cancel this request" onClick={() => setConfirmCancel(true)} disabled={cancel.isPending}
                className="border-brand-300 text-brand-600 transition-colors hover:border-brand-700 hover:bg-brand-700 hover:text-white focus-visible:border-brand-700 focus-visible:bg-brand-700 focus-visible:text-white">
                <Ban className="h-4 w-4" /> Cancel
              </Button>
            )}
            {request.can_resubmit && (
              <Button size="sm" className="bg-[#972e26] text-white hover:bg-[#972e26]/90" onClick={() => onResubmit(request)}>
                <RotateCcw className="h-4 w-4" /> Edit and resubmit
              </Button>
            )}
          </footer>
        </div>

        <aside ref={side} className="flex flex-col border-t lg:min-h-0 lg:border-t-0 lg:border-l">
          {panel === "preview" && preview && (
            <InlinePreview request={request} file={preview} onExpand={() => setViewing(preview)} />
          )}
          {panel === "approvers" && (
            <SidePanel title="Approvers" note={`${levels.length} level${levels.length === 1 ? "" : "s"}, one after another`} onClose={preview && (() => setPanel("preview"))}>
              <ApproverPanel request={request} />
            </SidePanel>
          )}
          {panel === "history" && (
            <SidePanel title="Timeline" onClose={() => setPanel(preview ? "preview" : "approvers")}>
              <ApprovalHistory logs={request.logs} />
            </SidePanel>
          )}
        </aside>
      </div>

      <PreviewDialog request={request} file={viewing} onClose={() => setViewing(null)} />
      <ConfirmationDialog
        open={confirmCancel}
        onOpenChange={setConfirmCancel}
        title={`Cancel ${request.name}?`}
        confirmLabel="Yes, cancel it"
        dismissLabel="Keep request"
        message="Approvers will no longer be able to act on it. This cannot be undone."
        onConfirm={() => cancel.mutate({ name, remarks: "" }, { onError: fail("Could not cancel the request.") })}
      />
    </div>
  );
}

function PanelButton({ label, icon: Icon, active, onClick }: { label: string; icon: LucideIcon; active: boolean; onClick: () => void }) {
  return (
    <Button variant="ghost" size="icon" aria-label={label} aria-pressed={active} title={label} onClick={onClick}
      className={cn(active && "bg-brand-100 text-brand-600 hover:bg-brand-200 hover:text-brand-700")}>
      <Icon className="h-4 w-4" />
    </Button>
  );
}

function SidePanel({ title, note, onClose, children }: { title: string; note?: string; onClose?: () => void; children: ReactNode }) {
  return (
    <section aria-label={title} className="flex min-h-0 flex-1 flex-col bg-brand-50/50">
      <div className="flex shrink-0 items-center gap-2 border-b bg-white px-4 py-2">
        <h3 className="text-sm font-semibold">{title}</h3>
        {note && <span className="text-xs text-muted-foreground">{note}</span>}
        {onClose && (
          <Button variant="ghost" size="sm" className="ml-auto h-7 px-2 text-xs" onClick={onClose}>
            <X className="h-3.5 w-3.5" /> Close {title.toLowerCase()}
          </Button>
        )}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-4">{children}</div>
    </section>
  );
}

/** Who rejected it, where and why, and what the requester can do next. */
function RejectedNote({ request }: { request: AdhocRequest }) {
  const row = request.approvers.find((a) => a.status === "Rejected");
  if (!row) return null;
  return (
    <section aria-label="Rejected" className="flex gap-2 rounded-md border border-brand-300 bg-brand-50 p-3 text-sm">
      <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-brand-600" />
      <div className="min-w-0 space-y-1">
        <p className="font-medium text-brand-700">Rejected by {row.approver_name} at {levelTitle(row.level, row.level_name)}</p>
        {row.remarks && <p className="max-h-24 overflow-y-auto whitespace-pre-wrap break-words">{row.remarks}</p>}
        {request.can_resubmit && (
          <p className="text-xs text-muted-foreground">Edit and resubmit to start again from level 1, or cancel the request.</p>
        )}
      </div>
    </section>
  );
}

/** The request at a glance. */
function RequestFacts({ request }: { request: AdhocRequest }) {
  const signers = request.approvers.filter((a) => a.sign_required || a.signature).length;
  const levels = groupByLevel(request.approvers);
  const current = levels.find((l) => l.number === request.current_level)?.rows ?? [];
  const facts: [string, React.ReactNode][] = [
    ["Requested by", `${request.requester_name} (${request.requester})`],
    ["Requested on", formatDateTime(request.requested_on)],
    ...(request.has_amount
      ? [["Amount", <span className="font-semibold tabular-nums">{formatAmount(request.amount, request.currency)}</span>] as [string, React.ReactNode]]
      : []),
    ["Progress", progressLabel({
      status: request.status, current: request.current_level, total: levels.length,
      size: current.length, approved: current.filter((a) => a.status === "Approved").length,
    })],
    ["Signing", signers ? `${signers} of ${request.approvers.length} approvers sign` : "Not needed"],
    ...(request.round > 1 ? [["Round", String(request.round)] as [string, React.ReactNode]] : []),
  ];
  return (
    <dl className="grid grid-cols-[120px_minmax(0,1fr)] gap-x-4 gap-y-2 text-sm">
      {facts.map(([label, value]) => (
        <div key={label} className="contents">
          <dt className="text-muted-foreground">{label}</dt>
          <dd className="min-w-0 break-words">{value}</dd>
        </div>
      ))}
    </dl>
  );
}
