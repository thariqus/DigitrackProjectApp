import type { LspStatus, TradeConfig, TradeType } from "./types";

export const LSP_BASE_PATH = "/jh-digitrack/lsp-portal";

export const INCENTIVE_DETAIL_TYPES = ["Distributor", "Sales Team", "Customer"] as const;

/** Open (not finished) LSPs: one per Month / Country / Brand, the flow refuses a second. */
export const OPEN_STATUSES: LspStatus[] = ["Draft", "Submitted", "Returned for Revision"];

const channel = { key: "channel", label: "Channel", kind: "select", source: "channels" } as const;
const group = { key: "group", label: "Group", kind: "text" } as const;
const hierarchy = { key: "hierarchy", label: "Hierarchy", kind: "text" } as const;
const customer = { key: "customer", label: "Customer", kind: "text" } as const;
const customerCount = { key: "customerCount", label: "Count of Customer", kind: "number" } as const;
const article = { key: "article", label: "Article Details", kind: "text" } as const;
const originalPtt = { key: "originalPtt", label: "Original PTT", kind: "number" } as const;
const discountPtt = { key: "discountPtt", label: "Discount PTT", kind: "number" } as const;
const difference = { key: "difference", label: "Difference", kind: "calc" } as const;
const uom = { key: "uom", label: "UOM", kind: "select", source: "uoms" } as const;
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
