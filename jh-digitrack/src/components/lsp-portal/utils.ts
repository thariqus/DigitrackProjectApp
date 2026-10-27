import { LSP_BASE_PATH, TRADE_CONFIG } from "./constants";
import type { DisplayOutlet, Lsp, LspRole, LspSummary, SummaryInputs, TradeRow, TradeType } from "./types";

export const num = (v: unknown) => Number(v) || 0;

export const fmt = (v: unknown) =>
  num(v).toLocaleString("en-AE", { maximumFractionDigits: 2 });

export const pct = (a: unknown, b: unknown) => (num(b) ? (num(a) / num(b)) * 100 : 0);

export const formatDate = (iso: string) =>
  iso ? new Date(iso).toLocaleDateString("en-GB") : "-";

const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export interface MonthOption {
  /** "2026-10-01", as saved in the record's Month field */
  value: string;
  /** "Oct 2026" */
  label: string;
}

/** The month starting `offset` months from `from` (default: this month). */
export function monthOption(offset = 0, from = new Date()): MonthOption {
  const d = new Date(from.getFullYear(), from.getMonth() + offset, 1);
  const m = d.getMonth();
  return {
    value: `${d.getFullYear()}-${String(m + 1).padStart(2, "0")}-01`,
    label: `${MONTH_NAMES[m]} ${d.getFullYear()}`,
  };
}

/** Months an LSP can be planned for: the last 3 months to a year ahead. */
export const planningMonths = () => Array.from({ length: 16 }, (_, i) => monthOption(i - 3));

/** The month after an LSP's month (default for Duplicate). */
export const nextMonth = (monthDate: string) =>
  monthDate ? monthOption(1, new Date(`${monthDate}T00:00:00`)) : monthOption(1);

/** Only the Brand Manager holding the open Prepare task edits the LSP. */
export const isEditable = (lsp: LspSummary, role: LspRole) => role === "Brand Manager" && Boolean(lsp.task?.canEdit);

export const roleLandingPath = (role: LspRole) =>
  `${LSP_BASE_PATH}/${role === "DGM" ? "approvals" : "home"}`;

/** Where "Open" takes a user: DGMs review submitted LSPs, everyone else gets the editor. */
export const lspOpenPath = (lsp: LspSummary, role: LspRole) =>
  role === "DGM" && lsp.task?.step === "dgm_review"
    ? `${LSP_BASE_PATH}/approvals/${lsp.id}`
    : `${LSP_BASE_PATH}/lsp/${lsp.id}/summary`;

export const defaultSummaryInputs = (): SummaryInputs => ({
  salesBudget: 0,
  salesPlanned: 0,
  budgetEligibility: 0,
  spendsEligibility: 0,
  rebates: 0,
  damages: 0,
  others: 0,
  focSupport: 0,
});

/** Value of a trade cell, deriving the calculated columns. */
export function calcTradeField(type: TradeType, row: TradeRow, key: string) {
  if (key === "difference") {
    return type === "sellOut"
      ? num(row.originalRsp) - num(row.discountRsp)
      : num(row.originalPtt) - num(row.discountPtt);
  }
  if (key === "totalQty") return num(row.suggestedQty) + num(row.focQty);
  if (key === "spendPct") {
    return type === "qps" ? pct(row.giftValue, row.projectedValue) : pct(row.totalSpend, row.salesExp);
  }
  return row[key] ?? "";
}

const rowSpend = (r: TradeRow) => num(r.totalSpend) + num(r.giftValue);
const rowSales = (r: TradeRow) => num(r.salesExp) + num(r.projectedValue);

export function tradeOverview(lsp: Lsp) {
  return (Object.keys(TRADE_CONFIG) as TradeType[]).map((type) => {
    const rows = lsp.tradeExpense[type] ?? [];
    const spend = rows.reduce((s, r) => s + rowSpend(r), 0);
    const sales = rows.reduce((s, r) => s + rowSales(r), 0);
    return { type, label: TRADE_CONFIG[type].label, rows: rows.length, spend, sales, pct: pct(spend, sales) };
  });
}

export interface DisplaySummaryRow {
  channel: string;
  remark: string;
  outlets: number;
  displayAmount: number;
  salesProjection: number;
  actualSales: number;
  expectedRoi: number;
  actualRoi: number;
}

export function buildDisplaySummary(rows: DisplayOutlet[]): DisplaySummaryRow[] {
  const map = new Map<string, DisplaySummaryRow>();
  rows.forEach((r) => {
    const k = `${r.channel || "Unspecified"}|${r.remark || ""}`;
    const x = map.get(k) ?? {
      channel: r.channel || "",
      remark: r.remark || "",
      outlets: 0,
      displayAmount: 0,
      salesProjection: 0,
      actualSales: 0,
      expectedRoi: 0,
      actualRoi: 0,
    };
    x.outlets++;
    x.displayAmount += num(r.displayAmount);
    x.salesProjection += num(r.salesValue);
    x.actualSales += num(r.actualSales);
    map.set(k, x);
  });
  return [...map.values()].map((x) => ({
    ...x,
    expectedRoi: x.displayAmount ? x.salesProjection / x.displayAmount : 0,
    actualRoi: x.displayAmount ? x.actualSales / x.displayAmount : 0,
  }));
}

export const tradeSpend = (lsp: Lsp) =>
  Object.values(lsp.tradeExpense).flat().reduce((s, r) => s + rowSpend(r), 0);
export const displaySpend = (lsp: Lsp) =>
  lsp.display.selected.reduce((s, r) => s + num(r.displayAmount), 0);
export const incentiveSpend = (lsp: Lsp) =>
  lsp.incentive.summary.reduce((s, r) => s + num(r.value), 0);
export const totalLspSpend = (lsp: Lsp) => tradeSpend(lsp) + displaySpend(lsp) + incentiveSpend(lsp);

export function summaryComputed(lsp: Lsp) {
  const i = lsp.summaryInputs;
  const lspSpend = totalLspSpend(lsp);
  const incentives = incentiveSpend(lsp);
  const netSpendEligibility = num(i.spendsEligibility) - num(i.rebates) - num(i.damages) - num(i.others);
  const totalSpendEligibility = netSpendEligibility + num(i.focSupport);
  return {
    incentives,
    lspSpend,
    netSpendEligibility,
    totalSpendEligibility,
    pctBudget: pct(lspSpend, i.salesBudget),
    pctPlanned: pct(lspSpend, i.salesPlanned),
    focPct: pct(i.focSupport, i.salesPlanned),
    difference: totalSpendEligibility - lspSpend,
    actSpendPct: pct(lspSpend, i.salesPlanned),
  };
}
