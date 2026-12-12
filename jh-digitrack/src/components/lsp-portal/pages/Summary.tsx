import { useState } from "react";
import { useNavigate } from "react-router";
import { Ban, CalendarPlus, FileSpreadsheet, Send } from "lucide-react";
import { toast } from "sonner";

import ConfirmationDialog from "@/components/ConfirmationDialog";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

import { notifyError } from "../api";
import { LSP_BASE_PATH } from "../constants";
import { exportLspFamily } from "../export";
import { useLspStore } from "../store";
import { buildIncentiveSummary, canAddMidMonth, canExport, consolidation, fmt, formatDate, isMidMonth, num, round2, summaryComputed } from "../utils";
import {
  Accordion,
  CellInput,
  CommentDialog,
  DisplaySummaryTable,
  DistributorCard,
  IncentiveSummaryReadOnly,
  Notice,
  PageHeader,
  SectionCard,
  StatusBadge,
  TradeOverviewTable,
  gridClass,
  headClass,
  numClass,
} from "../components/shared";
import { SaveDraftButton, StepFooter, useLspEditor } from "../components/editor";
import type { SummaryInputs } from "../types";

function SummaryBox({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[1.2fr_0.8fr] overflow-hidden rounded-lg border border-[#dce5e7] bg-white" title={hint}>
      <div className="flex items-center bg-[#eef3f4] px-3 py-2.5 text-sm font-medium text-gray-700">{label}</div>
      <div className="flex items-center justify-end px-2 py-1.5">{children}</div>
    </div>
  );
}

const SectionTitle = ({ children }: { children: string }) => (
  <div className="col-span-full mt-2 text-[11px] font-bold tracking-wider text-gray-500 uppercase">{children}</div>
);

/**
 * A Summary figure worked out from Sales Planned and a stored input, that can also be typed: typing it sets the
 * stored input (Spends Eligibility sets % to Planned Sales, Rebate % sets Rebates), so either one fills the other.
 * While typing, the box keeps the user's text.
 */
function PlannedLinkedInput({ value, planned, editable, suffix = "", onType }: {
  value: number;
  planned: number;
  editable: boolean;
  suffix?: string;
  onType: (typed: string) => void;
}) {
  const [text, setText] = useState<string | null>(null);
  if (!editable)
    return (
      <span className="px-2 text-sm font-semibold tabular-nums text-gray-600">
        {fmt(value)}
        {suffix}
      </span>
    );
  return (
    <>
      <CellInput
        numeric
        className="max-w-40 text-right text-sm font-semibold"
        value={text ?? (value ? round2(value) : "")}
        readOnly={!planned}
        placeholder={planned ? "" : "Enter Sales Planned"}
        onFocus={() => setText(value ? String(round2(value)) : "")}
        onBlur={() => setText(null)}
        onChange={(e) => {
          setText(e.target.value);
          onType(e.target.value.trim());
        }}
      />
      {suffix && <span className="pr-1 text-sm text-gray-500">{suffix}</span>}
    </>
  );
}

/** 6 decimals keep a typed amount exact enough (1,000 / 55,000 = 1.818182%). */
const pctText = (amount: string, planned: number) => (amount === "" ? "" : String(Math.round((num(amount) / planned) * 100 * 1e6) / 1e6));

export default function Summary() {
  const navigate = useNavigate();
  const { lsp, editable, update, save, dirty } = useLspEditor();
  const { role, context, submitLsp, cancelLsp, createMidMonth } = useLspStore();
  const [confirmSubmit, setConfirmSubmit] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [confirmMidMonth, setConfirmMidMonth] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const midMonth = isMidMonth(lsp);
  const i = lsp.summaryInputs;
  const cons = consolidation(lsp);
  const c = summaryComputed(i, cons.total.total);
  // A Mid-Month Addition plans against its LSP's Summary; Sales Budget / Budget Eligibility come from the LSP Target
  const fromTarget = (key: keyof SummaryInputs) => Boolean(lsp.target) && (key === "salesBudget" || key === "budgetEligibility");
  const inputsEditable = editable && !midMonth;

  const setInput = (key: keyof SummaryInputs, value: string) => update((d) => void (d.summaryInputs[key] = value));

  const input = (label: string, key: keyof SummaryInputs, suffix = "") => (
    <SummaryBox label={fromTarget(key) ? `${label} (target)` : label}>
      {!inputsEditable || fromTarget(key) ? (
        // Read-only figures are formatted like the calculated ones (1,837,942.67, not 1837942.667558233)
        <span className="px-2 text-sm font-semibold tabular-nums text-gray-600">
          {fmt(i[key])}
          {suffix}
        </span>
      ) : (
        <>
          <CellInput
            numeric
            value={i[key]}
            className="h-8 border-0 text-right text-sm font-semibold tabular-nums shadow-none md:text-sm"
            onChange={(e) => setInput(key, e.target.value)}
          />
          {suffix && <span className="pr-1 text-sm text-gray-500">{suffix}</span>}
        </>
      )}
    </SummaryBox>
  );
  const calc = (label: string, value: number, percent = false, hint?: string) => (
    <SummaryBox label={label} hint={hint}>
      <span className={cn("px-2 text-sm font-semibold tabular-nums text-gray-900", value < 0 && "text-red-600")}>
        {fmt(value)}
        {percent && "%"}
      </span>
    </SummaryBox>
  );

  const onSubmit = async () => {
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

  const onMidMonth = async () => {
    try {
      const name = await createMidMonth(lsp.id);
      toast.success(`Mid-Month Addition ${name} created.`);
      navigate(`${LSP_BASE_PATH}/lsp/${name}/trade`);
    } catch (error) {
      notifyError(error, "The Mid-Month Addition could not be created.");
    }
  };

  const onExport = async () => {
    try {
      await exportLspFamily(lsp);
      toast.success("Excel workbook downloaded.");
    } catch (err) {
      console.error(err);
      notifyError(err, "Excel export failed.");
    }
  };

  const promotionRows: [string, keyof typeof cons.bom][] = [
    ["Trade Spend", "trade"],
    ["Incentive", "incentive"],
    ["Display", "display"],
    ["Total LSP Spend", "total"],
  ];
  const planned = Number(i.salesPlanned) || 0;
  const pctOf = (v: number) => (planned ? `${fmt((v / planned) * 100)}%` : "-");

  return (
    <div>
      <PageHeader
        title={midMonth ? "Mid-Month Addition Summary" : "LSP Summary"}
        description="Consolidated monthly LSP, in the layout of the Excel Summary sheet."
        actions={
          <>
            {canExport(lsp, role) && (
              <Button variant="outline" onClick={onExport}>
                <FileSpreadsheet /> Export to Excel
              </Button>
            )}
            {canAddMidMonth(lsp, role) && (
              <Button variant="outline" onClick={() => setConfirmMidMonth(true)}>
                <CalendarPlus /> Add Mid-Month Promotions
              </Button>
            )}
            {editable && (
              <>
                <Button variant="outline" className="text-red-600 hover:text-red-700" onClick={() => setConfirmCancel(true)}>
                  <Ban /> Cancel {midMonth ? "Addition" : "LSP"}
                </Button>
                <Button disabled={submitting} onClick={() => setConfirmSubmit(true)}>
                  <Send /> {submitting ? "Submitting..." : "Submit for approval"}
                </Button>
              </>
            )}
          </>
        }
      />

      {lsp.status === "Approved" && (
        <div className="mb-4">
          <DistributorCard lsp={lsp} />
        </div>
      )}

      {midMonth && (
        <div className="mb-4">
          <Notice>
            Mid-Month Addition to <b>{lsp.parentId}</b>: only the promotions added here need DGM approval; the approved LSP stays unchanged.
            {lsp.midMonthCutoff && <> Additions close on {formatDate(lsp.midMonthCutoff)}.</>}
          </Notice>
        </div>
      )}

      <SectionCard title={`Monthly summary – ${lsp.month} / ${lsp.country} / ${lsp.brand}`}>
        <p className="mb-3 text-xs text-muted-foreground">
          {midMonth
            ? `The planning figures are those of ${lsp.parentId}.`
            : lsp.status === "Approved" || lsp.status === "Cancelled"
              ? `Sales Budget and Budget Eligibility as they were when the LSP was ${lsp.status.toLowerCase()}; later LSP Target changes do not change them.`
              : lsp.target
              ? `Sales Budget and Budget Eligibility come from the LSP Target for ${lsp.month} / ${lsp.country} / ${lsp.brand} (Budget Qty ${fmt(lsp.target.budgetQty)}).`
              : `No LSP Target for ${lsp.month} / ${lsp.country} / ${lsp.brand}; enter Sales Budget and Budget Eligibility.`}
        </p>
        <div className="grid gap-3 md:grid-cols-2">
          <SectionTitle>Planning</SectionTitle>
          {input("Sales Budget", "salesBudget")}
          {input("Sales Planned", "salesPlanned")}
          {input("Budget Eligibility", "budgetEligibility")}
          <SummaryBox label="Spends Eligibility" hint="Sales Planned x % to Planned Sales; typing it sets the %">
            <PlannedLinkedInput
              value={(planned * num(i.plannedSalesPct)) / 100}
              planned={planned}
              editable={inputsEditable}
              onType={(v) => setInput("plannedSalesPct", pctText(v, planned))}
            />
          </SummaryBox>
          {calc("% to Budgeted Sales", c.pctBudget, true, "Budget Eligibility / Sales Budget")}
          {input("% to Planned Sales", "plannedSalesPct", "%")}

          <SectionTitle>Deductions</SectionTitle>
          {input("Rebates", "rebates")}
          <SummaryBox label="Rebate %" hint="Rebates / Sales Planned; typing the % fills Rebates (Sales Planned x %)">
            <PlannedLinkedInput
              value={planned ? (num(i.rebates) / planned) * 100 : 0}
              planned={planned}
              editable={inputsEditable}
              suffix="%"
              onType={(v) => setInput("rebates", v === "" ? "" : String(round2((planned * num(v)) / 100)))}
            />
          </SummaryBox>
          {input("Damages", "damages")}
          {input("Near Exp.", "nearExp")}
          {input("Others", "others")}

          <SectionTitle>Calculated values</SectionTitle>
          {calc("Net Spend Eligibility", c.netSpendEligibility, false, "Spends Eligibility - Rebates - Damages - Near Exp. - Others")}
          {input("FOC / HO Funds Support", "focSupport")}
          {calc("Total Spend Eligibility", c.totalSpendEligibility, false, "Net Spend Eligibility + FOC / HO Funds Support")}
          {calc("FOC HO % to Planned Sales", c.focPct, true)}
          {calc("% To Planned Sales", c.totalEligPct, true, "Total Spend Eligibility / Sales Planned")}
        </div>

        <div className="mt-5 text-[11px] font-bold tracking-wider text-gray-500 uppercase">Promotion summary</div>
        <Table className={cn(gridClass, "mt-2")}>
          <TableHeader>
            <TableRow>
              {["", "Beginning of Month", `Mid-Month Additions (${cons.approvedCount})`, "Total"].map((h, idx) => (
                <TableHead key={h || idx} className={cn(headClass, idx > 0 && "text-right")}>{h}</TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {promotionRows.map(([label, key]) => (
              <TableRow key={key} className={cn(key === "total" && "font-semibold")}>
                <TableCell className="text-sm">{label}</TableCell>
                <TableCell className={numClass}>{fmt(cons.bom[key])}</TableCell>
                <TableCell className={numClass}>{fmt(cons.additions[key])}</TableCell>
                <TableCell className={numClass}>{fmt(cons.total[key])}</TableCell>
              </TableRow>
            ))}
            <TableRow>
              <TableCell className="text-sm">% Sales Planned</TableCell>
              <TableCell className={numClass}>{pctOf(cons.bom.total)}</TableCell>
              <TableCell className={numClass}>{pctOf(cons.additions.total)}</TableCell>
              <TableCell className={numClass}>{pctOf(cons.total.total)}</TableCell>
            </TableRow>
          </TableBody>
        </Table>
        {midMonth && <p className="mt-1 text-xs text-muted-foreground">Mid-Month Additions include this addition and the approved ones.</p>}
        {cons.pending.length > 0 && (
          <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            Not counted yet:
            {cons.pending.map((p) => (
              <button key={p.id} type="button" className="flex items-center gap-1 underline" onClick={() => navigate(`${LSP_BASE_PATH}/lsp/${p.id}/summary`)}>
                {p.id} <StatusBadge status={p.status} />
              </button>
            ))}
          </div>
        )}

        <div className="mt-5 grid gap-3 md:grid-cols-2">
          <SectionTitle>Final summary</SectionTitle>
          {calc("LSP Spend", c.lspSpend, false, "Beginning of Month + Mid-Month Additions")}
          {calc("Difference", c.difference, false, "Total Spend Eligibility - LSP Spend")}
          {calc("Act Spends var %", c.actSpendVarPct, true, "Difference / Sales Planned")}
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

      <Accordion title={midMonth ? "Trade expense details (this addition)" : "Trade expense details"} defaultOpen>
        <TradeOverviewTable lsp={lsp} />
      </Accordion>
      <Accordion title="Display summary">
        <DisplaySummaryTable outlets={lsp.display.selected} />
      </Accordion>
      <Accordion title="Incentive summary">
        <IncentiveSummaryReadOnly rows={buildIncentiveSummary(lsp.incentive.details, lsp.incentive.summary, context.incentiveTypes)} />
      </Accordion>

      <StepFooter current="summary">
        <SaveDraftButton section="Summary" variant="outline" />
      </StepFooter>

      <ConfirmationDialog
        open={confirmSubmit}
        onOpenChange={setConfirmSubmit}
        title="Submit for DGM approval?"
        message="Editing is locked until the DGM approves it or returns it for revision."
        onConfirm={onSubmit}
      />
      <ConfirmationDialog
        open={confirmMidMonth}
        onOpenChange={setConfirmMidMonth}
        title="Add Mid-Month promotions?"
        message={`A Mid-Month Addition to ${lsp.id} is created for the new promotions. It is approved by the DGM on its own; ${lsp.id} stays unchanged.`}
        onConfirm={onMidMonth}
      />
      <CommentDialog
        open={confirmCancel}
        onOpenChange={setConfirmCancel}
        title={midMonth ? "Cancel this Mid-Month Addition?" : "Cancel this LSP?"}
        description={
          midMonth
            ? "The addition is closed for good; the approved LSP is not affected."
            : "The LSP is closed for good and its month, region and brand are free for a new LSP."
        }
        confirmLabel="Cancel"
        onConfirm={onCancel}
      />
    </div>
  );
}
