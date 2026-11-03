import * as XLSX from "xlsx";

import { TRADE_CONFIG, TRADE_TYPES } from "./constants";
import { buildDisplaySummary, calcTradeField, num, pct, summaryComputed } from "./utils";
import type { Lsp } from "./types";

type Cell = string | number;

const safeName = (s: string) => s.replace(/[^a-z0-9_-]+/gi, "_");

/** Numeric columns are exported as numbers so Excel formulas work on them. */
const cell = (v: unknown, numeric: boolean): Cell =>
  numeric ? num(v) : v === undefined || v === null ? "" : String(v);

function buildSheets(lsp: Lsp): { name: string; rows: Cell[][] }[] {
  const header: Cell[] = ["Month", lsp.month, "Country", lsp.country, "Brand", lsp.brand];

  const trade: Cell[][] = [header, []];
  TRADE_TYPES.forEach((type) => {
    const cfg = TRADE_CONFIG[type];
    trade.push([cfg.label], cfg.columns.map((c) => c.label));
    lsp.tradeExpense[type].forEach((r) =>
      trade.push(
        cfg.columns.map((c) =>
          c.kind === "calc" ? calcTradeField(type, r, c.key) : cell(r[c.key], c.kind === "number" || c.kind === "price")
        )
      )
    );
    trade.push([]);
  });

  const selected = lsp.display.selected;
  const display: Cell[][] = [
    header,
    [],
    ["Display Summary"],
    ["Channel", "Remark", "No. of Ols", "Display Amount", "Sales Projection", "Exp. ROI", "Actual Sales", "Actual ROI"],
    ...buildDisplaySummary(selected).map((r) => [
      r.channel, r.remark, r.outlets, r.displayAmount, r.salesProjection, r.expectedRoi, r.actualSales, r.actualRoi,
    ]),
    [],
    ["Selected Outlets"],
    ["Group", "Hierarchy", "Customer Code", "Customer Name", "Channel", "Remark", "Start Date", "Tentative Date", "Sales Value", "Display Amount", "Actual Sales"],
    ...selected.map((r) => [
      r.group, r.hierarchy, r.code, r.name, r.channel, r.remark, r.startDate, r.tentativeDate,
      num(r.salesValue), num(r.displayAmount), num(r.actualSales),
    ]),
  ];

  const incentive: Cell[][] = [
    header,
    [],
    ["Incentive Summary"],
    ["Serial No.", "No. of Customer", "Planned Sale", "Incentive Type", "Value", "% to Sale", "Attachment"],
    ...lsp.incentive.summary.map((r, i) => [
      i + 1, num(r.customerCount), num(r.plannedSale), r.incentiveType, num(r.value), pct(r.value, r.plannedSale), r.attachment,
    ]),
    [],
    ["Incentive Details"],
    ["Type", "Summary", "No.", "Type of Incentive", "Names"],
    ...lsp.incentive.details.map((r) => [r.type, r.summary, num(r.no), r.incentiveType, r.names]),
  ];

  const i = lsp.summaryInputs;
  const c = summaryComputed(lsp);
  const summary: Cell[][] = [
    ["LSP SUMMARY"],
    [],
    ["Country", lsp.country],
    ["Month", lsp.month, "Brand", lsp.brand],
    [],
    ["Sales Budget", num(i.salesBudget), "Sales Planned", num(i.salesPlanned)],
    ["Budget Eligibility", num(i.budgetEligibility), "Spends Eligibility", num(i.spendsEligibility)],
    ["% to Budgeted Sales", c.pctBudget, "% to Planned Sales", c.pctPlanned],
    [],
    ["Rebates", num(i.rebates), "Damages", num(i.damages)],
    ["Incentives", c.incentives, "Others", num(i.others)],
    [],
    ["Calculated Values"],
    ["Net Spend Eligibility", c.netSpendEligibility, "FOC/HO Funds support", num(i.focSupport)],
    ["Total Spend Eligibility", c.totalSpendEligibility, "FOC HO % to Planned Sales", c.focPct],
    ["% To Planned Sales", c.actSpendPct],
    [],
    ["Final Summary"],
    ["LSP Spend", c.lspSpend, "Difference", c.difference],
    ["Act Spends %", c.actSpendPct],
  ];

  return [
    { name: "Trade Expense", rows: trade },
    { name: "Display", rows: display },
    { name: "Incentive", rows: incentive },
    { name: "Summary", rows: summary },
  ];
}

export function exportLspToExcel(lsp: Lsp) {
  const wb = XLSX.utils.book_new();
  buildSheets(lsp).forEach(({ name, rows }) =>
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), name)
  );
  XLSX.writeFile(wb, `LSP_${safeName(lsp.month)}_${safeName(lsp.country)}_${safeName(lsp.brand)}.xlsx`);
}
