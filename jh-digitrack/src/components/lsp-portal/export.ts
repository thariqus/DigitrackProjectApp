import * as XLSX from "xlsx";

import { lspApi } from "./api";
import { BEGINNING_OF_MONTH, MID_MONTH, TRADE_CONFIG, TRADE_TYPES } from "./constants";
import { buildDisplaySummary, buildIncentiveSummary, displaySummaryTotal, cellValue, consolidation, displayDays, isMidMonth, num, pct, summaryComputed, visibleColumns } from "./utils";
import type { Lsp } from "./types";

type Cell = string | number;

const safeName = (s: string) => s.replace(/[^a-z0-9_-]+/gi, "_");

/** Numeric columns are exported as numbers so Excel formulas work on them. */
const cell = (v: unknown, numeric: boolean): Cell =>
  numeric ? num(v) : v === undefined || v === null ? "" : String(v);

/** "Beginning of Month" or "Mid-Month Addition (LSP-00523)": the line identifier of the export. */
const identifier = (lsp: Lsp) => (isMidMonth(lsp) ? `${MID_MONTH} (${lsp.id})` : BEGINNING_OF_MONTH);

/**
 * Workbook of an LSP and its Mid-Month Additions: every line with its identifier, and the Summary with the
 * Beginning of Month, Mid-Month and consolidated totals (the client's Summary sheet layout).
 */
function buildSheets(root: Lsp, additions: Lsp[], summaryOf: Lsp): { name: string; rows: Cell[][] }[] {
  const all = [root, ...additions];
  const header: Cell[] = ["Month", root.month, "Region", root.country, "Brand", root.brand];

  const trade: Cell[][] = [header, []];
  TRADE_TYPES.forEach((type) => {
    const columns = visibleColumns(type, root.logic);
    trade.push([TRADE_CONFIG[type].label], ["Identifier", ...columns.map((c) => c.label)]);
    all.forEach((lsp) =>
      lsp.tradeExpense[type].forEach((r) =>
        trade.push([
          identifier(lsp),
          ...columns.map((c) =>
            c.kind === "calc" || c.derived?.(r, lsp.logic)
              ? cellValue(type, r, c, lsp.logic)
              : cell(r[c.key], c.kind === "number" || c.kind === "price")
          ),
        ])
      )
    );
    trade.push([]);
  });

  const outlets = all.flatMap((lsp) => lsp.display.selected.map((r) => ({ lsp, r })));
  const displaySummary = buildDisplaySummary(outlets.map((o) => o.r));
  const displayTotal = displaySummaryTotal(displaySummary);
  const display: Cell[][] = [
    header,
    [],
    ["Display Summary"],
    ["Channel", "Display Type", "No. of Outlets", "Display Amount", "Sales Projection", "Expense %"],
    ...displaySummary.map((r) => [r.channel, r.remark, r.outlets, r.displayAmount, r.salesProjection, r.expensePct]),
    ...(displaySummary.length ? [["Total", "", displayTotal.outlets, displayTotal.displayAmount, displayTotal.salesProjection, displayTotal.expensePct]] : []),
    [],
    ["Selected Outlets"],
    ["Identifier", "Group (Channel)", "Hierarchy", "Customer Code", "Customer Name", "Display Type", "Start Date", "Tentative Date", "No. of Days", "Projected Sales Value", "Display Amount", "% Spend"],
    ...outlets.map(({ lsp, r }) => [
      identifier(lsp), r.channel, r.hierarchy, r.code, r.name, r.remark, r.startDate, r.tentativeDate, displayDays(r),
      num(r.salesValue), num(r.displayAmount), pct(r.displayAmount, r.salesValue),
    ]),
  ];

  const details = all.flatMap((lsp) => lsp.incentive.details.map((r) => ({ lsp, r })));
  const incentive: Cell[][] = [
    header,
    [],
    ["Incentive Summary"],
    ["Serial No.", "Incentive Type", "No. of Names", "Planned Sale", "Value", "% to Sale", "Remarks", "Attachment"],
    ...buildIncentiveSummary(details.map((d) => d.r), root.incentive.summary, []).map((r, i) => [
      i + 1, r.incentiveType, r.nameCount, r.plannedSale, r.value, pct(r.value, r.plannedSale), r.remarks, r.attachment,
    ]),
    [],
    ["Incentive Details"],
    ["Identifier", "Type of Incentive", "Customer Code", "Name", "Count", "Sales Planned", "Incentive", "Incentive %"],
    ...details.map(({ lsp, r }) => [
      identifier(lsp), r.incentiveType, r.customerCode, r.name, num(r.teamCount) || "", num(r.salesPlanned), num(r.value), num(r.pct),
    ]),
  ];

  const i = root.summaryInputs;
  const cons = consolidation(summaryOf);
  const c = summaryComputed(i, cons.total.total);
  const spendRow = (label: string, key: keyof typeof cons.bom): Cell[] => [label, cons.bom[key], cons.additions[key], cons.total[key]];
  const summary: Cell[][] = [
    ["LSP SUMMARY"],
    [],
    ["Region", root.country],
    ["Month", root.month, "Brand", root.brand],
    [],
    ["Sales Budget", num(i.salesBudget), "Sales Planned", num(i.salesPlanned)],
    ["Budget Eligibility", num(i.budgetEligibility), "Spends Eligibility", c.spendsEligibility],
    ["% to Budgeted Sales", c.pctBudget, "% to Planned Sales", num(i.plannedSalesPct)],
    [],
    ["Rebates", num(i.rebates), "Rebate %", pct(i.rebates, i.salesPlanned)],
    ["Damages", num(i.damages), "Near Exp.", num(i.nearExp)],
    ["Others", num(i.others)],
    [],
    ["Calculated Values"],
    ["Net Spend Eligibility", c.netSpendEligibility, "FOC/HO Funds support", num(i.focSupport)],
    ["Total Spend Eligibility", c.totalSpendEligibility, "FOC HO % to Planned Sales", c.focPct],
    ["% To Planned Sales", c.totalEligPct],
    [],
    ["Promotion Summary", BEGINNING_OF_MONTH, "Mid-Month Additions", "Total"],
    spendRow("Trade Spend", "trade"),
    spendRow("Incentive", "incentive"),
    spendRow("Display", "display"),
    spendRow("Total LSP Spend", "total"),
    ["% Sales Planned", pct(cons.bom.total, i.salesPlanned), pct(cons.additions.total, i.salesPlanned), pct(cons.total.total, i.salesPlanned)],
    [],
    ["Final Summary"],
    ["LSP Spend", c.lspSpend, "Difference", c.difference],
    ["Act Spends var %", c.actSpendVarPct],
  ];

  return [
    { name: "Trade Expense", rows: trade },
    { name: "Display", rows: display },
    { name: "Incentive", rows: incentive },
    { name: "Summary", rows: summary },
  ];
}

/**
 * Exports an LSP with its family: the Beginning of Month LSP and its approved Mid-Month Additions (plus the
 * given addition itself when it is not approved yet).
 */
export async function exportLspFamily(lsp: Lsp) {
  const root = isMidMonth(lsp) ? await lspApi.getLsp(lsp.parentId) : lsp;
  const ids = lsp.related.filter((r) => r.type === MID_MONTH && (r.status === "Approved" || r.id === lsp.id)).map((r) => r.id);
  const additions = await Promise.all(ids.map((id) => (id === lsp.id ? Promise.resolve(lsp) : lspApi.getLsp(id))));
  const wb = XLSX.utils.book_new();
  buildSheets(root, additions, lsp).forEach(({ name, rows }) => XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), name));
  const suffix = isMidMonth(lsp) ? `_${lsp.id}` : "";
  XLSX.writeFile(wb, `LSP_${safeName(root.month)}_${safeName(root.country)}_${safeName(root.brand)}${suffix}.xlsx`);
}
