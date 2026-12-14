import {
  ALL_ARTICLES,
  ALL_CUSTOMERS,
  ALL_HIERARCHIES,
  LSP_BASE_PATH,
  MID_MONTH,
  MS_AP,
  QPS_BY_REMARK,
  SALES_TEAM,
  TRADE_CONFIG,
  TRADE_TYPES,
  UOM_VALUE,
} from "./constants";
import type {
  DisplayOutlet,
  IncentiveDetailRow,
  IncentiveSummaryRow,
  Lsp,
  LspArticle,
  LspCustomer,
  LspRole,
  LspSummary,
  RegionLogic,
  SummaryInputs,
  TradeColumn,
  TradeRow,
  TradeType,
} from "./types";

export const num = (v: unknown) => Number(v) || 0;

/** Rounded to 2 decimals (a value filled from another one). */
export const round2 = (v: number) => Math.round(v * 100) / 100;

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

export const isMidMonth = (lsp: Pick<LspSummary, "type">) => lsp.type === MID_MONTH;

/** "Nov 2026 | UAE | RKG", with "Mid-Month" for an addition. */
export const lspTitle = (lsp: LspSummary) =>
  `${lsp.month} | ${lsp.country} | ${lsp.brand}${isMidMonth(lsp) ? " | Mid-Month" : ""}`;

export const roleLandingPath = (role: LspRole) =>
  `${LSP_BASE_PATH}/${role === "DGM" ? "approvals" : role === "Support" ? "history" : "home"}`;

/** Where "Open" takes a user: DGMs review submitted LSPs, everyone else gets the editor (read-only when not theirs). */
export const lspOpenPath = (lsp: LspSummary, role: LspRole) =>
  role === "DGM" && lsp.task?.step === "dgm_review"
    ? `${LSP_BASE_PATH}/approvals/${lsp.id}`
    : `${LSP_BASE_PATH}/lsp/${lsp.id}/summary`;

/** Support exports approved LSPs only. */
export const canExport = (lsp: LspSummary, role: LspRole) => role !== "Support" || lsp.status === "Approved";

/** Approved LSPs go to their distributor: Brand Managers, DGMs and LSP Support can download or (re)send the file. */
export const canSendToDistributor = (lsp: LspSummary) => lsp.status === "Approved";

/** One line on the distributor email of an LSP; `warn` when it has not reached the distributor. */
export function distributorStatus(lsp: LspSummary): { text: string; warn: boolean } {
  const d = lsp.distributor;
  if (!d.name) return { text: "No distributor mapped", warn: true };
  if (lsp.status !== "Approved") return { text: "", warn: false };
  if (d.lastMail?.status === "Sent") return { text: `Emailed ${formatDate(d.lastMail.on)}`, warn: false };
  if (d.lastMail?.status === "Pending") return { text: "Email pending", warn: false };
  if (d.lastMail?.status === "Failed") return { text: "Email failed", warn: true };
  return { text: d.hasEmail ? "Not emailed" : "No email address", warn: true };
}

/** An approved Beginning of Month LSP takes Mid-Month Additions until the cut-off day (LSP Settings). */
export function canAddMidMonth(lsp: Lsp, role: LspRole) {
  if (role !== "Brand Manager" || isMidMonth(lsp) || lsp.status !== "Approved") return false;
  if (!lsp.midMonthCutoff) return true;
  const today = new Date();
  const cutoff = new Date(`${lsp.midMonthCutoff}T23:59:59`);
  return today <= cutoff;
}

export const defaultSummaryInputs = (): SummaryInputs => ({
  salesBudget: 0,
  salesPlanned: 0,
  budgetEligibility: 0,
  plannedSalesPct: 0,
  rebates: 0,
  damages: 0,
  nearExp: 0,
  others: 0,
  focSupport: 0,
});

const uniqueSorted = (values: string[]) => [...new Set(values.filter(Boolean))].sort();

const isPicked = (v: unknown, all: string) => Boolean(v) && v !== all;

// ---------------------------------------------------------------- customers

/** Choices for a row's Channel / Hierarchy / Customer Code / Customer Name, each narrowed by the ones before it. */
export function customerChoices(customers: LspCustomer[], row: TradeRow): Record<string, string[]> {
  const inChannel = customers.filter((c) => c.channel === row.channel);
  const inHierarchy = isPicked(row.hierarchy, ALL_HIERARCHIES) ? inChannel.filter((c) => c.hierarchy === row.hierarchy) : inChannel;
  // A code can cover several outlets (and some codes are "0"), so a chosen code narrows the names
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

// ---------------------------------------------------------------- articles and prices

/** FOC rows can cover every article ("Select All"); their Original PTT and Cost are then typed in. */
const allowsAllArticles = (type: TradeType) => type === "foc";

/**
 * Choices for a row's Article / FOC Article code and name: the brand's articles of the row's channel.
 * A code can also have a promotional line ("... PRICE OFF"), so a chosen code narrows the names.
 */
export function articleChoices(articles: LspArticle[], row: TradeRow, type: TradeType): Record<string, string[]> {
  const inChannel = articles.filter((a) => a.channel === row.channel);
  const all = allowsAllArticles(type) ? [ALL_ARTICLES] : [];
  const codes = [...all, ...uniqueSorted(inChannel.map((a) => a.code))];
  const names = (code: unknown) =>
    code === ALL_ARTICLES ? all : [...all, ...uniqueSorted(inChannel.filter((a) => !code || a.code === code).map((a) => a.name))];
  return { articleCode: codes, articleName: names(row.articleCode), focArticleCode: codes, focArticleName: names(row.focArticleCode) };
}

const isSpecific = (code: unknown, name: unknown) => Boolean(code || name) && code !== ALL_ARTICLES && name !== ALL_ARTICLES;

const findArticle = (articles: LspArticle[], row: TradeRow, code: unknown, name: unknown) =>
  isSpecific(code, name)
    ? articles.find((a) => a.channel === row.channel && a.code === code && a.name === name && a.uom === row.uom)
    : undefined;

const hasArticle = (row: TradeRow) => Boolean(row.articleCode || row.articleName);

/**
 * The master price of a price cell ("From System"): Original PTT / Cost of the row's channel, article and
 * UOM; FOC Cost is the free (FOC) article's, the bought article's when none is chosen. Undefined when the
 * article is "Select All" or the master has no (non-zero) price: the cell is then typed in.
 */
export function masterPrice(type: TradeType, row: TradeRow, key: string, articles: LspArticle[]): number | undefined {
  const bought = findArticle(articles, row, row.articleCode, row.articleName);
  const article =
    type === "foc" && key === "cost" && (row.focArticleCode || row.focArticleName)
      ? findArticle(articles, row, row.focArticleCode, row.focArticleName)
      : bought;
  const value = key === "cost" ? article?.cost : article?.ptt;
  return value && value > 0 ? value : undefined;
}

const priceKeys = (type: TradeType) => TRADE_CONFIG[type].columns.filter((c) => c.kind === "price").map((c) => c.key);

/** A price cell is typed in when the row has an article but the master has no price for it. */
export const isManualPrice = (type: TradeType, row: TradeRow, key: string, articles: LspArticle[]) =>
  hasArticle(row) && masterPrice(type, row, key, articles) === undefined;

/** Sets the master prices of a row after its channel, article or UOM changed; prices not in the master are cleared for typing. */
export function applyPrices(type: TradeType, row: TradeRow, articles: LspArticle[]) {
  priceKeys(type).forEach((key) => {
    const price = masterPrice(type, row, key, articles);
    row[key] = price ?? "";
  });
}

/** Sets an Article / FOC Article cell: a code with one name fills it, a name fills its code. The caller applies the prices. */
export function setArticleCell(row: TradeRow, key: string, value: string, articles: LspArticle[]) {
  const [codeKey, nameKey] = key.startsWith("foc") ? ["focArticleCode", "focArticleName"] : ["articleCode", "articleName"];
  if (value === ALL_ARTICLES) {
    row[codeKey] = row[nameKey] = value;
    return;
  }
  const inChannel = articles.filter((a) => a.channel === row.channel);
  if (key === codeKey) {
    const names = uniqueSorted(inChannel.filter((a) => a.code === value).map((a) => a.name));
    row[codeKey] = value;
    row[nameKey] = names.length === 1 ? names[0] : "";
  } else {
    const match = inChannel.find((a) => a.name === value && (!row[codeKey] || a.code === row[codeKey])) ?? inChannel.find((a) => a.name === value);
    row[codeKey] = match?.code ?? "";
    row[nameKey] = match?.name ?? "";
  }
}

/** Keeps a saved value selectable when it is no longer in the master (renamed or disabled). */
export const withSaved = (options: readonly string[], value: string) =>
  value && !options.includes(value) ? [value, ...options] : [...options];

// ---------------------------------------------------------------- trade calculations

/** Columns shown for the region's logic, with the region's labels. */
export const visibleColumns = (type: TradeType, logic: RegionLogic): TradeColumn[] =>
  TRADE_CONFIG[type].columns
    .filter((c) => !c.only || Object.entries(c.only).every(([k, v]) => logic[k as keyof RegionLogic] === v))
    .map((c) => ({ ...c, label: c.labels?.[logic.qpsLogic] ?? c.labels?.[logic.marginSupportLogic] ?? c.label }));

/**
 * Calculated values of a trade row, the same formulas as `lsp_calculations.py` (the record's controller):
 * - Sell In / Sell Out: Difference = Original - Offer; Total Spend = Qty x Difference;
 *   Revenue = Qty x Original PTT (Sell Out: Qty x PTT, not the RSP)
 * - FOC: Scheme "6+1"; Total FOC Qty = Total Qty / (Suggested Qty x FOC Qty);
 *   Net PTT = Original PTT x Total Qty / (Total Qty + Total FOC Qty); Sales Exp = Total Qty x PTT; Spend = Total FOC Qty x Cost
 * - QPS (from QPS Qty): Gift Qty = floor(Total Qty / QPS Qty); Proj. Value = Total Qty x Avg. PTT; Spend = Gift Qty x Gift Value
 * - QPS (by Remark): Gift Qty per Customer entered for every remark; Revenue = Total Qty x Avg. PTT (UOM Value: Count x Avg. PTT);
 *   Spend = Count x Gift Qty per Customer x Gift Value (Gold Coin, Voucher and Other alike)
 * - Margin Support: Revised Cost = Offer PTT x (1 - Margin); Difference = Cost - Revised Cost; Revenue = Qty x Offer PTT;
 *   A&P Support: Total Cost = LC + A&P; Cost before A&P = Moving Cost - A&P; Difference = Moving Cost - Cost before A&P; Sales Exp = Qty x Actual PTT
 * - Invoice Discount: Revenue = Inv. Value x Count; Total Spend = Disc. % x Inv. Value x Count
 */
export function calcRow(type: TradeType, row: TradeRow, logic: RegionLogic): Record<string, number | string> {
  const qty = num(row.suggestedQty);
  const out: Record<string, number | string> = {};
  switch (type) {
    case "sellIn":
    case "sellOut": {
      const original = num(type === "sellIn" ? row.originalPtt : row.originalRsp);
      const offer = num(type === "sellIn" ? row.discountPtt : row.discountRsp);
      out.difference = original - offer;
      out.totalSpend = qty * out.difference;
      // Sell Out: the discount is on the RSP, Revenue is at PTT
      out.salesExp = qty * (type === "sellIn" ? original : num(row.originalPtt));
      break;
    }
    case "foc": {
      const perScheme = qty * num(row.focQty);
      out.focScheme = qty || num(row.focQty) ? `${qty}+${num(row.focQty)}` : "";
      out.focUnits = perScheme ? num(row.totalQty) / perScheme : 0;
      const allUnits = num(row.totalQty) + out.focUnits;
      out.netPtt = allUnits ? (num(row.originalPtt) * num(row.totalQty)) / allUnits : 0;
      out.salesExp = num(row.totalQty) * num(row.originalPtt);
      out.totalSpend = out.focUnits * num(row.cost);
      break;
    }
    case "qps": {
      const giftValue = num(row.giftValue);
      if (logic.qpsLogic === QPS_BY_REMARK) {
        const count = num(row.customerCount);
        out.giftQty = num(row.giftQty);
        out.totalSpend = count * out.giftQty * giftValue;
        out.projectedValue = row.uom === UOM_VALUE ? count * num(row.avgValue) : num(row.totalQty) * num(row.avgValue);
      } else {
        out.giftQty = num(row.qpsQty) ? Math.floor(num(row.totalQty) / num(row.qpsQty)) : 0;
        out.totalSpend = out.giftQty * giftValue;
        out.projectedValue = num(row.totalQty) * num(row.avgValue);
      }
      out.spendPct = pct(out.totalSpend, out.projectedValue);
      return out;
    }
    case "marginSupport": {
      const cost = num(row.cost);
      const apCost = num(row.apCost);
      const moving = num(row.discountPtt) * (1 - num(row.marginSupport) / 100);
      out.revisedCost = moving;
      if (logic.marginSupportLogic === MS_AP) {
        out.totalCost = cost + apCost;
        out.costBeforeAp = moving - apCost;
        out.difference = moving - out.costBeforeAp;
        out.salesExp = qty * num(row.originalPtt);
      } else {
        out.totalCost = cost;
        out.costBeforeAp = 0;
        out.difference = cost - moving;
        out.salesExp = qty * num(row.discountPtt);
      }
      out.totalSpend = qty * out.difference;
      break;
    }
    case "invoiceDiscount": {
      const base = num(row.invoiceValue) * num(row.customerCount);
      out.salesExp = base;
      out.totalSpend = (num(row.discountPct) / 100) * base;
      break;
    }
  }
  out.spendPct = pct(out.totalSpend, out.salesExp);
  return out;
}

/** A cell's value: calculated columns (and derived Gift Qty) from `calcRow`, the rest as entered. */
export function cellValue(type: TradeType, row: TradeRow, column: TradeColumn, logic: RegionLogic): string | number {
  if (column.kind === "calc" || column.derived?.(row, logic)) return calcRow(type, row, logic)[column.key] ?? "";
  return row[column.key] ?? "";
}

/** Row problems the server refuses on submit (so the portal can flag them while typing). */
export function rowWarning(type: TradeType, row: TradeRow, logic: RegionLogic): string | null {
  const c = calcRow(type, row, logic);
  if (type === "marginSupport" && hasArticle(row) && num(c.difference) < 0) return "Negative difference: correct the Offer PTT or Req. Margin";
  if (type === "qps" && row.remark === "Other" && !String(row.remarkOther ?? "").trim()) return "Type the remark for Other";
  return null;
}

const rowSpend = (type: TradeType, r: TradeRow, logic: RegionLogic) => num(calcRow(type, r, logic).totalSpend);
const rowSales = (type: TradeType, r: TradeRow, logic: RegionLogic) => {
  const c = calcRow(type, r, logic);
  return num(type === "qps" ? c.projectedValue : c.salesExp);
};

export function tradeOverview(lsp: Lsp) {
  return TRADE_TYPES.map((type) => {
    const rows = lsp.tradeExpense[type] ?? [];
    const spend = rows.reduce((s, r) => s + rowSpend(type, r, lsp.logic), 0);
    const sales = rows.reduce((s, r) => s + rowSales(type, r, lsp.logic), 0);
    return { type, label: TRADE_CONFIG[type].label, rows: rows.length, spend, sales, pct: pct(spend, sales) };
  });
}

// ---------------------------------------------------------------- display

/** No. of Days of a display: Tentative Date - Start Date + 1 (both days count). */
export function displayDays(r: Pick<DisplayOutlet, "startDate" | "tentativeDate">) {
  if (!r.startDate || !r.tentativeDate) return 0;
  const ms = new Date(`${r.tentativeDate}T00:00:00`).getTime() - new Date(`${r.startDate}T00:00:00`).getTime();
  return Math.round(ms / 86_400_000) + 1;
}

export interface DisplaySummaryRow {
  channel: string;
  remark: string;
  outlets: number;
  displayAmount: number;
  salesProjection: number;
  expensePct: number;
}

/** Display Summary by channel and display type; Expense % = Display Amount / Sales Projection. */
export function buildDisplaySummary(rows: DisplayOutlet[]): DisplaySummaryRow[] {
  const map = new Map<string, DisplaySummaryRow>();
  rows.forEach((r) => {
    const k = `${r.channel || ""}|${r.remark || ""}`;
    const x = map.get(k) ?? { channel: r.channel || "", remark: r.remark || "", outlets: 0, displayAmount: 0, salesProjection: 0, expensePct: 0 };
    x.outlets++;
    x.displayAmount += num(r.displayAmount);
    x.salesProjection += num(r.salesValue);
    map.set(k, x);
  });
  return [...map.values()].map((x) => ({ ...x, expensePct: pct(x.displayAmount, x.salesProjection) }));
}

/** The Total row of the Display Summary: outlets and amounts added up, Expense % of the totals (not a sum of %). */
export function displaySummaryTotal(rows: DisplaySummaryRow[]) {
  const outlets = rows.reduce((s, r) => s + r.outlets, 0);
  const displayAmount = rows.reduce((s, r) => s + r.displayAmount, 0);
  const salesProjection = rows.reduce((s, r) => s + r.salesProjection, 0);
  return { outlets, displayAmount, salesProjection, expensePct: pct(displayAmount, salesProjection) };
}

// ---------------------------------------------------------------- incentive

/**
 * The Incentive Summary from the details, one row per incentive type (count of names, Sales Planned and
 * Value summed, %), with the Remarks / Attachment entered for that type.
 */
export function buildIncentiveSummary(details: IncentiveDetailRow[], saved: IncentiveSummaryRow[], types: readonly string[]): IncentiveSummaryRow[] {
  const map = new Map<string, IncentiveSummaryRow>();
  details.forEach((d) => {
    const type = d.incentiveType || "";
    const old = saved.find((s) => s.incentiveType === type);
    const x = map.get(type) ?? {
      rowName: old?.rowName,
      incentiveType: type,
      nameCount: 0,
      plannedSale: 0,
      value: 0,
      remarks: old?.remarks ?? "",
      attachment: old?.attachment ?? "",
    };
    // Sales Team rows carry a count of salesmen, the other types one name each
    x.nameCount += d.incentiveType === SALES_TEAM ? num(d.teamCount) : 1;
    x.plannedSale += num(d.salesPlanned);
    x.value += num(d.value);
    map.set(type, x);
  });
  const order = (t: string) => (types.includes(t) ? types.indexOf(t) : types.length);
  return [...map.values()].sort((a, b) => order(a.incentiveType) - order(b.incentiveType) || a.incentiveType.localeCompare(b.incentiveType));
}

// ---------------------------------------------------------------- totals and summary

export interface Spend {
  trade: number;
  incentive: number;
  display: number;
  total: number;
}

export function lspSpend(lsp: Lsp): Spend {
  const trade = TRADE_TYPES.reduce((s, type) => s + (lsp.tradeExpense[type] ?? []).reduce((t, r) => t + rowSpend(type, r, lsp.logic), 0), 0);
  const display = lsp.display.selected.reduce((s, r) => s + num(r.displayAmount), 0);
  const incentive = lsp.incentive.details.reduce((s, r) => s + num(r.value), 0);
  return { trade, incentive, display, total: trade + display + incentive };
}

const ZERO: Spend = { trade: 0, incentive: 0, display: 0, total: 0 };
const add = (a: Spend, b: Spend): Spend => ({
  trade: a.trade + b.trade,
  incentive: a.incentive + b.incentive,
  display: a.display + b.display,
  total: a.total + b.total,
});

/**
 * Beginning of Month and Mid-Month Addition spend, and the consolidated total: the approved additions
 * count, plus this LSP itself (live) when it is one. Pending additions are listed but not counted.
 */
export function consolidation(lsp: Lsp) {
  const live = lspSpend(lsp);
  const saved = (id: string) => {
    const r = lsp.related.find((x) => x.id === id);
    return r ? { trade: r.tradeSpend, incentive: r.incentiveSpend, display: r.displaySpend, total: r.lspSpend } : ZERO;
  };
  const midMonth = isMidMonth(lsp);
  const bom = midMonth ? saved(lsp.parentId) : live;
  const others = lsp.related.filter((r) => r.type === MID_MONTH && r.id !== lsp.id);
  const approved = others.filter((r) => r.status === "Approved").reduce((s, r) => add(s, saved(r.id)), ZERO);
  const additions = midMonth ? add(approved, live) : approved;
  return {
    bom,
    additions,
    total: add(bom, additions),
    pending: others.filter((r) => r.status !== "Approved"),
    approvedCount: others.filter((r) => r.status === "Approved").length + (midMonth ? 1 : 0),
  };
}

/** The Summary sheet's calculated values for the inputs and an LSP spend (the client's Nov 2026 Summary sheet). */
export function summaryComputed(i: SummaryInputs, spend: number) {
  const planned = num(i.salesPlanned);
  const spendsEligibility = (planned * num(i.plannedSalesPct)) / 100;
  const netSpendEligibility = spendsEligibility - num(i.rebates) - num(i.damages) - num(i.nearExp) - num(i.others);
  const totalSpendEligibility = netSpendEligibility + num(i.focSupport);
  const difference = totalSpendEligibility - spend;
  return {
    spendsEligibility,
    pctBudget: pct(i.budgetEligibility, i.salesBudget),
    netSpendEligibility,
    totalSpendEligibility,
    totalEligPct: pct(totalSpendEligibility, planned),
    focPct: pct(i.focSupport, planned),
    lspSpend: spend,
    pctPlanned: pct(spend, planned),
    difference,
    actSpendVarPct: pct(difference, planned),
  };
}
