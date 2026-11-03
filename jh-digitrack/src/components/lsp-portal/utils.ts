import { ALL_CUSTOMERS, ALL_HIERARCHIES, LSP_BASE_PATH, TRADE_CONFIG } from "./constants";
import type { DisplayOutlet, Lsp, LspArticle, LspCustomer, LspRole, LspSummary, SummaryInputs, TradeRow, TradeType } from "./types";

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

const uniqueSorted = (values: string[]) => [...new Set(values.filter(Boolean))].sort();

const isPicked = (v: unknown, all: string) => Boolean(v) && v !== all;

/** Choices for a row's Channel / Hierarchy / Customer Code / Customer Name, each narrowed by the ones before it. */
export function customerChoices(customers: LspCustomer[], row: TradeRow): Record<string, string[]> {
  const inChannel = customers.filter((c) => c.channel === row.channel);
  const inHierarchy = isPicked(row.hierarchy, ALL_HIERARCHIES) ? inChannel.filter((c) => c.hierarchy === row.hierarchy) : inChannel;
  // A code can cover several outlets, so a chosen code narrows the names
  const withCode = isPicked(row.customerCode, ALL_CUSTOMERS) ? inHierarchy.filter((c) => c.code === row.customerCode) : inHierarchy;
  const all = (all: string, values: string[]) => (row.channel ? [all, ...uniqueSorted(values)] : []);
  return {
    channel: uniqueSorted(customers.map((c) => c.channel)),
    hierarchy: all(ALL_HIERARCHIES, inChannel.map((c) => c.hierarchy)),
    customerCode: all(ALL_CUSTOMERS, inHierarchy.map((c) => c.code)),
    customerName: all(ALL_CUSTOMERS, withCode.map((c) => c.name)),
  };
}

/** Sets a Channel / Hierarchy / Customer cell: a change clears the cells after it; a customer fills its pair. */
export function setCustomerCell(row: TradeRow, key: string, value: string, customers: LspCustomer[]) {
  row[key] = value;
  if (key === "channel" || key === "hierarchy") {
    if (key === "channel") row.hierarchy = "";
    row.customerCode = "";
    row.customerName = "";
    return;
  }
  if (value === ALL_CUSTOMERS) {
    row.customerCode = ALL_CUSTOMERS;
    row.customerName = ALL_CUSTOMERS;
    return;
  }
  const inHierarchy = customers.filter(
    (c) => c.channel === row.channel && (!isPicked(row.hierarchy, ALL_HIERARCHIES) || c.hierarchy === row.hierarchy)
  );
  if (key === "customerCode") {
    const matches = inHierarchy.filter((c) => c.code === value);
    row.customerName = matches.length === 1 ? matches[0].name : "";
    if (matches.length && !row.hierarchy) row.hierarchy = matches[0].hierarchy;
  } else if (key === "customerName") {
    const match = inHierarchy.find(
      (c) => c.name === value && (!isPicked(row.customerCode, ALL_CUSTOMERS) || c.code === row.customerCode)
    ) ?? inHierarchy.find((c) => c.name === value);
    row.customerCode = match?.code ?? "";
    if (match && !row.hierarchy) row.hierarchy = match.hierarchy;
  }
}

/**
 * Choices for a row's Article / FOC Article code and name: the LSP PTT Cost articles of the row's
 * channel. A code can also have a promotional line ("... PRICE OFF"), so a chosen code narrows the names.
 */
export function articleChoices(articles: LspArticle[], row: TradeRow): Record<string, string[]> {
  const inChannel = articles.filter((a) => a.channel === row.channel);
  const codes = uniqueSorted(inChannel.map((a) => a.code));
  const names = (code: unknown) => uniqueSorted(inChannel.filter((a) => !code || a.code === code).map((a) => a.name));
  return { articleCode: codes, articleName: names(row.articleCode), focArticleCode: codes, focArticleName: names(row.focArticleCode) };
}

const findArticle = (articles: LspArticle[], row: TradeRow, code: unknown, name: unknown) =>
  articles.find((a) => a.channel === row.channel && a.code === code && a.name === name);

/**
 * Original PTT and Cost are "From System": the LSP PTT Cost price of the row's channel and article
 * (code and name). FOC Cost is the price of the free (FOC) article, the bought article when none is chosen.
 */
export function applyPrices(row: TradeRow, articles: LspArticle[]) {
  const bought = findArticle(articles, row, row.articleCode, row.articleName);
  const free = row.focArticleCode ? findArticle(articles, row, row.focArticleCode, row.focArticleName) : bought;
  row.originalPtt = bought?.ptt ?? "";
  row.cost = free?.cost ?? "";
}

/** The master prices are per EA: FOC rows in cartons take a manually entered Original PTT and Cost. */
export const MANUAL_PRICE_UOM = "CTN";
export const hasManualPrices = (type: TradeType, row: TradeRow) => type === "foc" && row.uom === MANUAL_PRICE_UOM;

/** Sets an Article / FOC Article cell: a code with one name fills it, a name fills its code. The caller applies the prices. */
export function setArticleCell(row: TradeRow, key: string, value: string, articles: LspArticle[]) {
  const [codeKey, nameKey] = key.startsWith("foc") ? ["focArticleCode", "focArticleName"] : ["articleCode", "articleName"];
  const inChannel = articles.filter((a) => a.channel === row.channel);
  if (key === codeKey) {
    const names = inChannel.filter((a) => a.code === value);
    row[codeKey] = value;
    row[nameKey] = names.length === 1 ? names[0].name : "";
  } else {
    const match = inChannel.find((a) => a.name === value && (!row[codeKey] || a.code === row[codeKey])) ?? inChannel.find((a) => a.name === value);
    row[codeKey] = match?.code ?? "";
    row[nameKey] = match?.name ?? "";
  }
}

/** Keeps a saved value selectable when it is no longer in the master (renamed or disabled). */
export const withSaved = (options: string[], value: string) =>
  value && !options.includes(value) ? [value, ...options] : options;

/**
 * Value of a trade cell, deriving the calculated columns (the record's server script and
 * `lsp_portal._calc_trade_rows` use the same formulas):
 * - Sell In: Total Spend = Suggested Qty x Difference; Revenue = Suggested Qty x Original PTT
 * - FOC: Scheme "6+1"; Total FOC Qty = Total Qty / (Suggested Qty x FOC Qty);
 *   Sales Exp = Total Qty x Original PTT; Spend = Total FOC Qty x Cost
 */
export function calcTradeField(type: TradeType, row: TradeRow, key: string): number | string {
  const qty = num(row.suggestedQty);
  if (key === "difference") {
    return type === "sellOut"
      ? num(row.originalRsp) - num(row.discountRsp)
      : num(row.originalPtt) - num(row.discountPtt);
  }
  if (type === "sellIn") {
    if (key === "totalSpend") return qty * (num(row.originalPtt) - num(row.discountPtt));
    if (key === "salesExp") return qty * num(row.originalPtt);
  }
  if (type === "foc") {
    const perScheme = qty * num(row.focQty);
    const focUnits = perScheme ? num(row.totalQty) / perScheme : 0;
    if (key === "focScheme") return qty || num(row.focQty) ? `${qty}+${num(row.focQty)}` : "";
    if (key === "focUnits") return focUnits;
    if (key === "salesExp") return num(row.totalQty) * num(row.originalPtt);
    if (key === "totalSpend") return focUnits * num(row.cost);
  }
  if (key === "spendPct") {
    return type === "qps"
      ? pct(row.giftValue, row.projectedValue)
      : pct(calcTradeField(type, row, "totalSpend"), calcTradeField(type, row, "salesExp"));
  }
  return row[key] ?? "";
}

const rowSpend = (type: TradeType, r: TradeRow) => num(calcTradeField(type, r, "totalSpend")) + num(r.giftValue);
const rowSales = (type: TradeType, r: TradeRow) => num(calcTradeField(type, r, "salesExp")) + num(r.projectedValue);

export function tradeOverview(lsp: Lsp) {
  return (Object.keys(TRADE_CONFIG) as TradeType[]).map((type) => {
    const rows = lsp.tradeExpense[type] ?? [];
    const spend = rows.reduce((s, r) => s + rowSpend(type, r), 0);
    const sales = rows.reduce((s, r) => s + rowSales(type, r), 0);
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
  (Object.keys(TRADE_CONFIG) as TradeType[]).reduce(
    (s, type) => s + (lsp.tradeExpense[type] ?? []).reduce((t, r) => t + rowSpend(type, r), 0),
    0
  );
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
