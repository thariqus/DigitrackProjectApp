import { useState } from "react";
import { useNavigate } from "react-router";
import { FileSpreadsheet, Send } from "lucide-react";
import { toast } from "sonner";

import ConfirmationDialog from "@/components/ConfirmationDialog";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";

import { LSP_BASE_PATH } from "../constants";
import { exportLspToExcel } from "../export";
import { useLspStore } from "../store";
import { fmt, summaryComputed } from "../utils";
import { Accordion, CellInput, DisplaySummaryTable, IncentiveSummaryReadOnly, PageHeader, SectionCard, TradeOverviewTable } from "../components/shared";
import { SaveDraftButton, StepFooter, useLspEditor } from "../components/editor";
import type { SummaryInputs } from "../types";

function SummaryBox({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[1.2fr_0.8fr] overflow-hidden rounded-lg border border-rose-100 bg-white">
      <div className="flex items-center bg-rose-50/70 px-3 py-2.5 text-sm font-medium text-gray-700">{label}</div>
      <div className="flex items-center justify-end px-2 py-1.5">{children}</div>
    </div>
  );
}

const SectionTitle = ({ children }: { children: string }) => (
  <div className="col-span-full mt-2 text-[11px] font-bold tracking-wider text-gray-500 uppercase">{children}</div>
);

export default function Summary() {
  const navigate = useNavigate();
  const { lsp, editable, update } = useLspEditor();
  const { submitLsp } = useLspStore();
  const [confirmSubmit, setConfirmSubmit] = useState(false);

  const i = lsp.summaryInputs;
  const c = summaryComputed(lsp);

  const input = (label: string, key: keyof SummaryInputs) => (
    <SummaryBox label={label}>
      <CellInput
        numeric
        value={i[key]}
        readOnly={!editable}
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
              <Button onClick={() => setConfirmSubmit(true)}>
                <Send /> Submit for approval
              </Button>
            )}
          </>
        }
      />

      <SectionCard title={`Monthly summary – ${lsp.month} / ${lsp.country} / ${lsp.brand}`}>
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
        onConfirm={() => {
          submitLsp(lsp.id);
          toast.success("LSP submitted for DGM approval.");
          navigate(`${LSP_BASE_PATH}/history`);
        }}
      />
    </div>
  );
}
