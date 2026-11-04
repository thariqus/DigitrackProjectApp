import type { LspStatus, TradeConfig, TradeType } from "./types";

export const LSP_BASE_PATH = "/jh-digitrack/lsp-portal";

export const INCENTIVE_DETAIL_TYPES = ["Distributor", "Sales Team", "Customer"] as const;

/** Open (not finished) LSPs: one per Month / Country / Brand, the flow refuses a second. */
export const OPEN_STATUSES: LspStatus[] = ["Draft", "Submitted", "Returned for Revision"];

/** The "all" choices of a row's Hierarchy and Customer: the row covers the whole channel / hierarchy. */
export const ALL_HIERARCHIES = "Select All";
export const ALL_CUSTOMERS = "All Customers";

/** Channel / Hierarchy / Customer Code / Customer Name are picked from the LSP Customer master of the LSP's country. */
const channel = { key: "channel", label: "Channel", kind: "customer" } as const;
const group = { key: "group", label: "Group", kind: "text" } as const;
const hierarchy = { key: "hierarchy", label: "Hierarchy", kind: "customer" } as const;
const customerCode = { key: "customerCode", label: "Customer Code", kind: "customer" } as const;
const customerName = { key: "customerName", label: "Customer Name", kind: "customer" } as const;
const customerCount = { key: "customerCount", label: "Count of Customer", kind: "number" } as const;
const article = { key: "article", label: "Article Details", kind: "text" } as const;
/** Sell In / FOC articles are picked from the LSP PTT Cost master of the row's channel; PTT and Cost come with them. */
const articleCode = { key: "articleCode", label: "Article Code", kind: "article" } as const;
const articleName = { key: "articleName", label: "Article Name", kind: "article" } as const;
const systemPtt = { key: "originalPtt", label: "Original PTT", kind: "price" } as const;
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
    columns: [
      channel, hierarchy, customerCode, customerName, articleCode, articleName, systemPtt,
      { key: "discountPtt", label: "Offer PTT", kind: "number" },
      difference, uom, suggestedQty,
      { key: "totalSpend", label: "Total Spend", kind: "calc" },
      { key: "salesExp", label: "Revenue", kind: "calc" },
      spendPct,
    ],
  },
  invoiceDiscount: {
    label: "Invoice Discount",
    columns: [channel, group, hierarchy, customerCode, customerName, customerCount, article, originalPtt, discountPtt, difference, uom, suggestedQty, totalSpend, salesExp, spendPct],
  },
  foc: {
    label: "FOC",
    columns: [
      channel, hierarchy, customerCode, customerName, customerCount, articleCode, articleName,
      { key: "focArticleCode", label: "FOC Article Code", kind: "article" },
      { key: "focArticleName", label: "FOC Article Name", kind: "article" },
      uom, systemPtt,
      { key: "cost", label: "Cost", kind: "price" },
      suggestedQty,
      { key: "focQty", label: "FOC Qty", kind: "number" },
      { key: "focScheme", label: "FOC Scheme", kind: "calc" },
      { key: "totalQty", label: "Total Qty", kind: "number" },
      { key: "focUnits", label: "Total FOC Qty", kind: "calc" },
      { key: "salesExp", label: "Sales Exp", kind: "calc" },
      { key: "totalSpend", label: "Spend", kind: "calc" },
      spendPct,
    ],
  },
  qps: {
    label: "QPS",
    columns: [
      channel, group, hierarchy, customerCode, customerName, customerCount,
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
      channel, group, hierarchy, customerCode, customerName, customerCount, article, uom,
      { key: "originalRsp", label: "Original RSP", kind: "number" },
      { key: "discountRsp", label: "Discount RSP", kind: "number" },
      difference, suggestedQty, totalSpend, salesExp, spendPct,
    ],
  },
  marginSupport: {
    label: "Margin Support Distributor",
    columns: [
      channel, group, hierarchy, customerCode, customerName, customerCount, article, originalPtt, discountPtt,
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
