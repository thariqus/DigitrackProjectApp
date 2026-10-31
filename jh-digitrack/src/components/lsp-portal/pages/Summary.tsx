import { useState } from "react";
import { useNavigate } from "react-router";
import { Ban, FileSpreadsheet, Send } from "lucide-react";
import { toast } from "sonner";

import ConfirmationDialog from "@/components/ConfirmationDialog";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";

import { notifyError } from "../api";
import { LSP_BASE_PATH } from "../constants";
import { exportLspToExcel } from "../export";
import { useLspStore } from "../store";
import { fmt, summaryComputed } from "../utils";
import { Accordion, CellInput, CommentDialog, DisplaySummaryTable, IncentiveSummaryReadOnly, PageHeader, SectionCard, TradeOverviewTable } from "../components/shared";
import { SaveDraftButton, StepFooter, useLspEditor } from "../components/editor";
import type { SummaryInputs } from "../types";

function SummaryBox({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[1.2fr_0.8fr] overflow-hidden rounded-lg border border-[#dce5e7] bg-white">
      <div className="flex items-center bg-[#eef3f4] px-3 py-2.5 text-sm font-medium text-gray-700">{label}</div>
      <div className="flex items-center justify-end px-2 py-1.5">{children}</div>
    </div>
  );
}

const SectionTitle = ({ children }: { children: string }) => (
  <div className="col-span-full mt-2 text-[11px] font-bold tracking-wider text-gray-500 uppercase">{children}</div>
);

export default function Summary() {
  const navigate = useNavigate();
  const { lsp, editable, update, save, dirty } = useLspEditor();
  const { submitLsp, cancelLsp } = useLspStore();
  const [confirmSubmit, setConfirmSubmit] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const i = lsp.summaryInputs;
  const c = summaryComputed(lsp);

  // Sales Budget and Budget Eligibility come from the LSP Target master when it has one
  const fromTarget = (key: keyof SummaryInputs) => Boolean(lsp.target) && (key === "salesBudget" || key === "budgetEligibility");

  const input = (label: string, key: keyof SummaryInputs) => (
    <SummaryBox label={fromTarget(key) ? `${label} (target)` : label}>
      <CellInput
        numeric
        value={i[key]}
        readOnly={!editable || fromTarget(key)}
        className="h-8 border-0 text-right text-sm font-semibold tabular-nums shadow-none md:text-sm"
        onChange={(e) => update((d) => void (d.summaryInputs[key] = e.target.value))}
      />
    </SummaryBox>
  );
  const calc = (label: string, value: number, percent = false) => (
    <SummaryBox label={label}>
      <span className="px-2 text-sm font-semibold tabular-nums text-gray-900">
        {fmt(value)}{percent && "%"}
      </span>
    </SummaryBox>
  );

  const onSubmit = async () => {
    const incomplete = lsp.display.selected.findIndex((r) => !r.code.trim() || !r.name.trim());
    if (incomplete >= 0) {
      toast.error(`Display outlet row ${incomplete + 1} needs a customer code and name.`);
      return;
    }
    setSubmitting(true);
    try {
      // Save first so no autosave of the draft runs after the Prepare task is done
      if (dirty && !(await save())) return;
      const message = await submitLsp(lsp);
      toast.success(message || "LSP submitted for DGM approval.");
      navigate(`${LSP_BASE_PATH}/history`);
    } catch (error) {
      notifyError(error, "The LSP could not be submitted.");
    } finally {
      setSubmitting(false);
    }
  };

  const onCancel = async (comment: string) => {
    try {
      if (dirty) await save();
      const message = await cancelLsp(lsp.id, comment);
      toast.success(message || "LSP cancelled.");
      setConfirmCancel(false);
      navigate(`${LSP_BASE_PATH}/history`);
    } catch (error) {
      notifyError(error, "The LSP could not be cancelled.");
    }
  };

  const onExport = () => {
    try {
      exportLspToExcel(lsp);
      toast.success("Excel workbook downloaded.");
    } catch (err) {
      console.error(err);
      toast.error("Excel export failed.");
    }
  };

  return (
    <div>
      <PageHeader
        title="LSP Summary"
        description="Consolidated monthly LSP, in the same box layout as the Excel summary."
        actions={
          <>
            <Button variant="outline" onClick={onExport}>
              <FileSpreadsheet /> Export to Excel
            </Button>
            {editable && (
              <>
                <Button variant="outline" className="text-red-600 hover:text-red-700" onClick={() => setConfirmCancel(true)}>
                  <Ban /> Cancel LSP
                </Button>
                <Button disabled={submitting} onClick={() => setConfirmSubmit(true)}>
                  <Send /> {submitting ? "Submitting..." : "Submit for approval"}
                </Button>
              </>
            )}
          </>
        }
      />

      <SectionCard title={`Monthly summary – ${lsp.month} / ${lsp.country} / ${lsp.brand}`}>
        <p className="mb-3 text-xs text-muted-foreground">
          {lsp.target
            ? `Sales Budget and Budget Eligibility come from the LSP Target for ${lsp.month} / ${lsp.country} / ${lsp.brand} (Budget Qty ${fmt(lsp.target.budgetQty)}).`
            : `No LSP Target for ${lsp.month} / ${lsp.country} / ${lsp.brand}; enter Sales Budget and Budget Eligibility.`}
        </p>
        <div className="grid gap-3 md:grid-cols-2">
          <SectionTitle>Planning</SectionTitle>
          {input("Sales Budget", "salesBudget")}
          {input("Sales Planned", "salesPlanned")}
          {input("Budget Eligibility", "budgetEligibility")}
          {input("Spends Eligibility", "spendsEligibility")}
          {calc("% to Budgeted Sales", c.pctBudget, true)}
          {calc("% to Planned Sales", c.pctPlanned, true)}

          <SectionTitle>Adjustments</SectionTitle>
          {input("Rebates", "rebates")}
          {input("Damages", "damages")}
          {calc("Incentives (auto)", c.incentives)}
          {input("Others", "others")}

          <SectionTitle>Calculated values</SectionTitle>
          {calc("Net Spend Eligibility", c.netSpendEligibility)}
          {input("FOC / HO Funds Support", "focSupport")}
          {calc("Total Spend Eligibility", c.totalSpendEligibility)}
          {calc("FOC / HO % to Planned Sales", c.focPct, true)}
          {calc("% to Planned Sales", c.actSpendPct, true)}
          {calc("LSP Spend", c.lspSpend)}

          <SectionTitle>Final summary</SectionTitle>
          {calc("Difference", c.difference)}
          {calc("Act Spends %", c.actSpendPct, true)}
        </div>

        <label className="mt-5 flex flex-col gap-1.5">
          <span className="text-xs font-medium text-gray-600">Comments (optional)</span>
          <Textarea
            value={lsp.internalComments}
            disabled={!editable}
            onChange={(e) => update((d) => void (d.internalComments = e.target.value))}
          />
        </label>
      </SectionCard>

      <Accordion title="Trade expense details" defaultOpen>
        <TradeOverviewTable lsp={lsp} />
      </Accordion>
      <Accordion title="Display summary">
        <DisplaySummaryTable outlets={lsp.display.selected} />
      </Accordion>
      <Accordion title="Incentive summary">
        <IncentiveSummaryReadOnly rows={lsp.incentive.summary} />
      </Accordion>

      <StepFooter current="summary">
        <SaveDraftButton section="Summary" variant="outline" />
      </StepFooter>

      <ConfirmationDialog
        open={confirmSubmit}
        onOpenChange={setConfirmSubmit}
        title="Submit for DGM approval?"
        message="Editing is locked until the DGM approves the LSP or returns it for revision."
        onConfirm={onSubmit}
      />
      <CommentDialog
        open={confirmCancel}
        onOpenChange={setConfirmCancel}
        title="Cancel this LSP?"
        description="The LSP is closed for good and its month, country and brand are free for a new LSP."
        confirmLabel="Cancel LSP"
        onConfirm={onCancel}
      />
    </div>
  );
}
