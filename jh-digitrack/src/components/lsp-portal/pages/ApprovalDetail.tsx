import { useState } from "react";
import { Navigate, useNavigate, useParams } from "react-router";
import { ArrowLeft, Check, Undo2 } from "lucide-react";
import { toast } from "sonner";

import ConfirmationDialog from "@/components/ConfirmationDialog";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";

import { notifyError } from "../api";
import { LSP_BASE_PATH } from "../constants";
import { useLspDoc, useLspStore } from "../store";
import { buildIncentiveSummary, consolidation, fmt, formatDate, isMidMonth, lspSpend, roleLandingPath, summaryComputed } from "../utils";
import {
  Accordion,
  DisplaySummaryTable,
  DistributorCard,
  IncentiveSummaryReadOnly,
  Notice,
  PageHeader,
  SectionCard,
  StatusBadge,
  TradeOverviewTable,
  TypeBadge,
} from "../components/shared";

export default function ApprovalDetail() {
  const { lspId } = useParams();
  const navigate = useNavigate();
  const { role, context, approveLsp, returnLsp } = useLspStore();
  const { data: lsp, isLoading } = useLspDoc(lspId);
  const [comment, setComment] = useState("");
  const [confirmApprove, setConfirmApprove] = useState(false);
  const [busy, setBusy] = useState(false);

  if (role !== "DGM") return <Navigate to={roleLandingPath(role)} replace />;

  const backToList = () => navigate(`${LSP_BASE_PATH}/approvals`);

  if (isLoading) {
    return <div className="py-8 text-center text-sm text-muted-foreground">Loading LSP...</div>;
  }

  if (!lsp) {
    return (
      <SectionCard>
        <div className="flex flex-col items-center gap-3 py-8 text-sm text-muted-foreground">
          This LSP could not be found.
          <Button onClick={backToList}>Back to approvals</Button>
        </div>
      </SectionCard>
    );
  }

  const task = lsp.task?.step === "dgm_review" ? lsp.task : null;
  // The DGM queue's task is claimed by whoever acts first; another DGM's claimed task is read-only
  const pending = Boolean(task?.canReview);
  const cons = consolidation(lsp);
  const c = summaryComputed(lsp.summaryInputs, cons.total.total);
  const midMonth = isMidMonth(lsp);

  const act = async (run: () => Promise<string | undefined>, done: string) => {
    setBusy(true);
    try {
      const message = await run();
      toast.success(message || done);
      backToList();
    } catch (error) {
      notifyError(error);
    } finally {
      setBusy(false);
    }
  };

  const onReturn = () => {
    if (!comment.trim()) {
      toast.error("Enter a comment explaining what needs to change.");
      return;
    }
    void act(() => returnLsp(lsp.id, comment.trim()), "LSP returned to the Brand Manager for revision.");
  };

  const details: [string, React.ReactNode][] = [
    ["Month", lsp.month],
    ["Country", lsp.country],
    ["Brand", lsp.brand],
    ["Type", midMonth ? <span className="flex items-center gap-1.5"><TypeBadge type={lsp.type} /> added to {lsp.parentId}</span> : "Beginning of Month"],
    ["Status", <StatusBadge status={lsp.status} />],
    ["Submitted By", lsp.createdBy],
    ["Submitted On", formatDate(lsp.submittedAt)],
    ...(task ? ([["With", task.assignedToName ?? "DGM queue (unclaimed)"], ["Due", task.dueOn ? formatDate(task.dueOn) : "-"]] as [string, string][]) : []),
    [midMonth ? "This Addition" : "LSP Spend", fmt(lspSpend(lsp).total)],
    ...(midMonth || cons.approvedCount ? ([["Consolidated Spend", fmt(cons.total.total)]] as [string, string][]) : []),
    ["Distributor", lsp.distributor.name ?? <span className="text-red-600">No distributor mapped</span>],
  ];

  return (
    <div>
      <PageHeader
        title="LSP for Approval"
        description={`${lsp.month} · ${lsp.country} · ${lsp.brand}`}
        actions={
          <>
            <Button variant="outline" onClick={backToList}>
              <ArrowLeft /> Back to list
            </Button>
            {pending && (
              <>
                <Button variant="destructive" disabled={busy} onClick={onReturn}>
                  <Undo2 /> Return for revision
                </Button>
                <Button className="bg-emerald-600 hover:bg-emerald-700" disabled={busy} onClick={() => setConfirmApprove(true)}>
                  <Check /> Approve
                </Button>
              </>
            )}
          </>
        }
      />

      {pending && (!lsp.distributor.name || !lsp.distributor.hasEmail) && (
        <div className="mb-4">
          <Notice tone="warning">
            {lsp.distributor.name
              ? `${lsp.distributor.name} has no email address yet`
              : `No distributor is mapped for ${lsp.country} / ${lsp.brand}`}
            : when approved, this LSP is not emailed to the distributor. LSP Support can complete the LSP Distributor master and send it from the LSP afterwards.
          </Notice>
        </div>
      )}

      {lsp.status === "Approved" && (
        <div className="mb-4">
          <DistributorCard lsp={lsp} />
        </div>
      )}

      {!pending && (
        <div className="mb-4">
          <Notice>
            {task
              ? `This LSP is with ${task.assignedToName ?? "another DGM"} for approval.`
              : `This LSP is ${lsp.status} and is not waiting for approval.`}
            {lsp.approvalComment && (
              <>
                {" "}
                <b>DGM comment:</b> {lsp.approvalComment}
              </>
            )}
          </Notice>
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <SectionCard title="LSP details">
          <dl className="grid grid-cols-[120px_1fr] gap-y-2 text-sm">
            {details.map(([label, value]) => (
              <div key={label} className="contents">
                <dt className="font-medium text-gray-600">{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
        </SectionCard>
        <SectionCard title="Comments (required when returning)">
          <Textarea
            value={comment}
            disabled={!pending}
            onChange={(e) => setComment(e.target.value)}
            placeholder="Enter comments for the Brand Manager..."
            className="min-h-28"
          />
        </SectionCard>
      </div>

      <Accordion title="1. Trade expense" defaultOpen>
        <TradeOverviewTable lsp={lsp} />
      </Accordion>
      <Accordion title="2. Display" defaultOpen>
        <DisplaySummaryTable outlets={lsp.display.selected} />
      </Accordion>
      <Accordion title="3. Incentive" defaultOpen>
        <IncentiveSummaryReadOnly rows={buildIncentiveSummary(lsp.incentive.details, lsp.incentive.summary, context.incentiveTypes)} />
      </Accordion>
      <Accordion title="4. Summary" defaultOpen>
        <div className="flex flex-wrap gap-x-6 gap-y-1 text-sm">
          <span><b>Sales Budget:</b> {fmt(lsp.summaryInputs.salesBudget)}</span>
          <span><b>Sales Planned:</b> {fmt(lsp.summaryInputs.salesPlanned)}</span>
          <span><b>Total Spend Eligibility:</b> {fmt(c.totalSpendEligibility)}</span>
          <span><b>LSP Spend{cons.approvedCount ? " (consolidated)" : ""}:</b> {fmt(c.lspSpend)}</span>
          <span><b>Difference:</b> {fmt(c.difference)}</span>
          <span><b>Act Spends var %:</b> {fmt(c.actSpendVarPct)}%</span>
        </div>
        <Button variant="link" className="mt-2 h-auto p-0" onClick={() => navigate(`${LSP_BASE_PATH}/lsp/${lsp.id}/summary`)}>
          Open the full LSP (read-only)
        </Button>
      </Accordion>

      <ConfirmationDialog
        open={confirmApprove}
        onOpenChange={setConfirmApprove}
        title="Approve this LSP?"
        message="The approved LSP is locked as historical data."
        onConfirm={() => act(() => approveLsp(lsp.id, comment.trim()), "LSP approved.")}
      />
    </div>
  );
}
