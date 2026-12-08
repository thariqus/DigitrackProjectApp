import type { LspStatus, LspType, TradeColumn, TradeConfig, TradeType } from "./types";

export const LSP_BASE_PATH = "/jh-digitrack/lsp-portal";

/** Open (not finished) LSPs: one Beginning of Month LSP per Month / Region / Brand, the record refuses a second. */
export const OPEN_STATUSES: LspStatus[] = ["Draft", "Submitted", "Returned for Revision"];

export const BEGINNING_OF_MONTH: LspType = "Beginning of Month";
export const MID_MONTH: LspType = "Mid-Month Addition";

/** The "all" choices of a row's Hierarchy, Customer and Article: the row covers all of them. */
export const ALL_HIERARCHIES = "Select All";
export const ALL_CUSTOMERS = "All Customers";
export const ALL_ARTICLES = "Select All";

export const QPS_FROM_QTY = "Gift Qty from QPS Qty";
export const QPS_BY_REMARK = "Gift Qty by Remark";
export const MS_STANDARD = "Cost less Revised Cost";
export const MS_AP = "A&P Support";
export const OTHER_REMARK = "Other";
export const UOM_VALUE = "Value";

/** Incentive types whose names are picked from the LSP Customer master (Sales Team names are typed). */
export const CUSTOMER_INCENTIVE_TYPES = ["Distributor", "No. of Customer"];

/** Sales Team names change often: the row keeps the number of salesmen (Count) instead of a name. */
export const SALES_TEAM = "Sales Team";

/** Channel / Hierarchy / Customer Code / Customer Name are picked from the LSP Customer master of the LSP's region. */
const channel: TradeColumn = { key: "channel", label: "Channel", kind: "customer" };
const hierarchy: TradeColumn = { key: "hierarchy", label: "Hierarchy", kind: "customer" };
const customerCode: TradeColumn = { key: "customerCode", label: "Customer Code", kind: "customer" };
const customerName: TradeColumn = { key: "customerName", label: "Customer Name", kind: "customer" };
const customers = [channel, hierarchy, customerCode, customerName];
const customerCount: TradeColumn = { key: "customerCount", label: "Count of Customer", kind: "number" };
/** Articles are the LSP brand's, from the LSP PTT Cost master of the row's channel; PTT and Cost come with article and UOM. */
const articleCode: TradeColumn = { key: "articleCode", label: "Article Code", kind: "article" };
const articleName: TradeColumn = { key: "articleName", label: "Article Name", kind: "article" };
const uom: TradeColumn = { key: "uom", label: "UOM", kind: "select", source: "uoms" };
const originalPtt: TradeColumn = { key: "originalPtt", label: "Original PTT", kind: "price" };
const offerPtt: TradeColumn = { key: "discountPtt", label: "Offer PTT", kind: "number" };
const difference: TradeColumn = { key: "difference", label: "Difference", kind: "calc" };
const suggestedQty: TradeColumn = { key: "suggestedQty", label: "Suggested Qty", kind: "number" };
const totalSpend: TradeColumn = { key: "totalSpend", label: "Total Spend", kind: "calc" };
const revenue: TradeColumn = { key: "salesExp", label: "Revenue", kind: "calc" };
const spendPct: TradeColumn = { key: "spendPct", label: "% Spend", kind: "calc" };

const ap = { marginSupportLogic: MS_AP } as const;
const withGroup = { msGroupColumns: true } as const;

/** Trade Expense tables in the order of the client's spend sheets. */
export const TRADE_CONFIG: Record<TradeType, TradeConfig> = {
  sellIn: {
    label: "Sell In",
    columns: [...customers, articleCode, articleName, uom, originalPtt, offerPtt, difference, suggestedQty, totalSpend, revenue, spendPct],
  },
  foc: {
    label: "FOC",
    columns: [
      ...customers, customerCount, articleCode, articleName,
      { key: "focArticleCode", label: "FOC Article Code", kind: "article" },
      { key: "focArticleName", label: "FOC Article Name", kind: "article" },
      uom, originalPtt,
      { key: "netPtt", label: "Net PTT", kind: "calc", hint: "Original PTT x Total Qty / (Total Qty + Total FOC Qty)" },
      { key: "cost", label: "Cost", kind: "price" },
      suggestedQty,
      { key: "focQty", label: "FOC Qty", kind: "number" },
      { key: "focScheme", label: "FOC Scheme", kind: "calc" },
      { key: "totalQty", label: "Total Qty", kind: "number" },
      { key: "focUnits", label: "Total FOC Qty", kind: "calc", hint: "Total Qty / (Suggested Qty x FOC Qty)" },
      { key: "salesExp", label: "Sales Exp", kind: "calc" },
      { key: "totalSpend", label: "Spend", kind: "calc" },
      spendPct,
    ],
  },
  qps: {
    label: "QPS",
    columns: [
      ...customers, customerCount,
      { key: "qpsQty", label: "QPS Qty", kind: "number", only: { qpsLogic: QPS_FROM_QTY } },
      { key: "uom", label: "UOM", kind: "select", source: "qpsUoms" },
      { key: "totalQty", label: "Total Qty", kind: "number" },
      { key: "avgValue", label: "Avg. PTT", kind: "number" },
      { key: "remark", label: "Remark", kind: "select", source: "qpsRemarks" },
      { key: "remarkOther", label: "Other Remark", kind: "text" },
      {
        key: "giftQty",
        label: "Gift Qty per Customer",
        kind: "number",
        derived: (_row, logic) => logic.qpsLogic === QPS_FROM_QTY,
        hint: "From QPS Qty: Total Qty / QPS Qty, rounded down. By Remark: entered per customer.",
      },
      { key: "giftValue", label: "Gift Value", kind: "number" },
      { key: "projectedValue", label: "Proj. Value", kind: "calc", labels: { [QPS_BY_REMARK]: "Revenue" } },
      { key: "totalSpend", label: "Spend", kind: "calc" },
      spendPct,
    ],
  },
  marginSupport: {
    label: "Margin Support",
    columns: [
      channel,
      { key: "group", label: "Group", kind: "select", source: "marginSupportGroups", only: withGroup },
      hierarchy, customerCode, customerName,
      { ...customerCount, only: withGroup },
      articleCode, articleName, uom,
      { key: "cost", label: "Cost (LC)", kind: "price" },
      { key: "apCost", label: "A&P", kind: "number", only: ap },
      { key: "totalCost", label: "Total Cost", kind: "calc", only: ap },
      { ...originalPtt, labels: { [MS_AP]: "Actual PTT" } },
      { ...offerPtt, labels: { [MS_AP]: "Discount PTT" } },
      { key: "marginSupport", label: "Req. Margin %", kind: "number", labels: { [MS_AP]: "Margin Support %" } },
      { key: "revisedCost", label: "Revised Cost", kind: "calc", labels: { [MS_AP]: "Moving Cost" } },
      { key: "costBeforeAp", label: "Cost before A&P", kind: "calc", only: ap },
      difference, suggestedQty, totalSpend,
      { ...revenue, labels: { [MS_AP]: "Sales Exp" } },
      spendPct,
    ],
  },
  sellOut: {
    label: "Sell Out",
    columns: [
      ...customers, articleCode, articleName, uom,
      { ...originalPtt, label: "PTT" },
      { key: "originalRsp", label: "Original RSP", kind: "number" },
      { key: "discountRsp", label: "Offer RSP", kind: "number" },
      difference, suggestedQty, revenue, totalSpend, spendPct,
    ],
  },
  invoiceDiscount: {
    label: "Invoice Discount",
    columns: [
      ...customers, customerCount,
      { key: "invoiceValue", label: "Inv. Value", kind: "number" },
      { key: "discountPct", label: "Disc. %", kind: "number" },
      revenue, totalSpend, spendPct,
    ],
  },
};

export const TRADE_TYPES = Object.keys(TRADE_CONFIG) as TradeType[];

/** Tables whose rows are priced from the LSP PTT Cost master. */
export const PRICED_TYPES: TradeType[] = ["sellIn", "sellOut", "foc", "marginSupport"];

export const EDITOR_STEPS = [
  { path: "trade", label: "Trade Expense" },
  { path: "display", label: "Display" },
  { path: "incentive", label: "Incentive" },
  { path: "summary", label: "Summary" },
] as const;
