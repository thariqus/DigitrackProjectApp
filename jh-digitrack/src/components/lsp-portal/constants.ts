import type { LspStatus, Outlet, TradeConfig, TradeType } from "./types";

export const LSP_BASE_PATH = "/jh-digitrack/lsp-portal";

export const MONTHS = [
  "Jan 2026", "Feb 2026", "Mar 2026", "Apr 2026", "May 2026", "Jun 2026",
  "Jul 2026", "Aug 2026", "Sep 2026", "Oct 2026", "Nov 2026", "Dec 2026",
];
export const COUNTRIES = ["UAE", "KSA", "Oman", "Qatar", "Bahrain", "Kuwait"];
export const BRANDS = ["RKG", "Luna", "Sooper", "Durra", "Berry Hills", "Cocon", "Moods"];
export const CHANNELS = ["Hyper Market", "Super Market", "Mini Market", "Van Sales", "HORECA"];
export const UOMS = ["PCS", "CTN", "KG", "L", "EA"];
export const STATUSES: LspStatus[] = ["Draft", "Submitted", "Returned for Revision", "Approved"];
export const INCENTIVE_DETAIL_TYPES = ["Distributor", "Sales Team", "Customer"] as const;

export const OUTLETS: Outlet[] = [
  { group: "Hyper Market", hierarchy: "National", code: "100001", name: "Lulu Hypermarket", channel: "Hyper Market" },
  { group: "Hyper Market", hierarchy: "National", code: "100002", name: "Carrefour", channel: "Hyper Market" },
  { group: "Super Market", hierarchy: "Local", code: "100101", name: "Union Coop", channel: "Super Market" },
  { group: "Super Market", hierarchy: "Regional", code: "100201", name: "Spinneys", channel: "Super Market" },
  { group: "Mini Market", hierarchy: "Local", code: "100301", name: "West Zone", channel: "Mini Market" },
  { group: "Mini Market", hierarchy: "Local", code: "100302", name: "Choithrams", channel: "Mini Market" },
  { group: "Hyper Market", hierarchy: "National", code: "100003", name: "Nesto", channel: "Hyper Market" },
  { group: "Super Market", hierarchy: "Regional", code: "100202", name: "Al Maya", channel: "Super Market" },
];

const channel = { key: "channel", label: "Channel", kind: "select", options: CHANNELS } as const;
const group = { key: "group", label: "Group", kind: "text" } as const;
const hierarchy = { key: "hierarchy", label: "Hierarchy", kind: "text" } as const;
const customer = { key: "customer", label: "Customer", kind: "text" } as const;
const customerCount = { key: "customerCount", label: "Count of Customer", kind: "number" } as const;
const article = { key: "article", label: "Article Details", kind: "text" } as const;
const originalPtt = { key: "originalPtt", label: "Original PTT", kind: "number" } as const;
const discountPtt = { key: "discountPtt", label: "Discount PTT", kind: "number" } as const;
const difference = { key: "difference", label: "Difference", kind: "calc" } as const;
const uom = { key: "uom", label: "UOM", kind: "select", options: UOMS } as const;
const suggestedQty = { key: "suggestedQty", label: "Suggested Qty", kind: "number" } as const;
const totalSpend = { key: "totalSpend", label: "Total Spend", kind: "number" } as const;
const salesExp = { key: "salesExp", label: "Sales Exp", kind: "number" } as const;
const spendPct = { key: "spendPct", label: "% Spend", kind: "calc" } as const;

export const TRADE_CONFIG: Record<TradeType, TradeConfig> = {
  sellIn: {
    label: "Sell In",
    columns: [channel, hierarchy, customer, article, originalPtt, discountPtt, difference, uom, suggestedQty, totalSpend, salesExp, spendPct],
  },
  invoiceDiscount: {
    label: "Invoice Discount",
    columns: [channel, group, hierarchy, customer, customerCount, article, originalPtt, discountPtt, difference, uom, suggestedQty, totalSpend, salesExp, spendPct],
  },
  foc: {
    label: "FOC",
    columns: [
      channel, group, hierarchy, customer, customerCount, article,
      { key: "focArticle", label: "FOC Article", kind: "text" },
      uom, originalPtt,
      { key: "cost", label: "Cost", kind: "number" },
      suggestedQty,
      { key: "focQty", label: "FOC Qty", kind: "number" },
      { key: "focScheme", label: "FOC Scheme", kind: "text" },
      { key: "totalQty", label: "Total Qty", kind: "calc" },
      salesExp,
      { key: "totalSpend", label: "Spend", kind: "number" },
      spendPct,
    ],
  },
  qps: {
    label: "QPS",
    columns: [
      channel, group, hierarchy, customer, customerCount,
      { key: "qty", label: "Qty", kind: "number" },
      { key: "projectedValue", label: "Proj. Value", kind: "number" },
      { key: "remark", label: "Remark", kind: "text" },
      { key: "giftQty", label: "Gift Qty", kind: "number" },
      { key: "giftValue", label: "Gift Value", kind: "number" },
      spendPct,
    ],
  },
  sellOut: {
    label: "Sell Out",
    columns: [
      channel, group, hierarchy, customer, customerCount, article, uom,
      { key: "originalRsp", label: "Original RSP", kind: "number" },
      { key: "discountRsp", label: "Discount RSP", kind: "number" },
      difference, suggestedQty, totalSpend, salesExp, spendPct,
    ],
  },
  marginSupport: {
    label: "Margin Support Distributor",
    columns: [
      channel, group, hierarchy, customer, customerCount, article, originalPtt, discountPtt,
      { key: "marginSupport", label: "Margin Support", kind: "number" },
      uom, suggestedQty, totalSpend, salesExp, spendPct,
    ],
  },
};

export const TRADE_TYPES = Object.keys(TRADE_CONFIG) as TradeType[];

export const EDITOR_STEPS = [
  { path: "trade", label: "Trade Expense" },
  { path: "display", label: "Display" },
  { path: "incentive", label: "Incentive" },
  { path: "summary", label: "Summary" },
] as const;
