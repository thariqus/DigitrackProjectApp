export type LspStatus = "Draft" | "Submitted" | "Returned for Revision" | "Approved";

export type LspRole = "Brand Manager" | "DGM";

export type TradeType =
  | "sellIn"
  | "invoiceDiscount"
  | "foc"
  | "qps"
  | "sellOut"
  | "marginSupport";

/** Editable cells keep the raw input string; calculations go through `num()`. */
export type CellValue = string | number;

export type TradeRow = Record<string, CellValue | undefined>;

export type TradeColumnKind = "text" | "number" | "select" | "calc";

export interface TradeColumn {
  key: string;
  label: string;
  kind: TradeColumnKind;
  options?: string[];
}

export interface TradeConfig {
  label: string;
  columns: TradeColumn[];
}

export interface Outlet {
  group: string;
  hierarchy: string;
  code: string;
  name: string;
  channel: string;
}

export interface DisplayOutlet extends Outlet {
  remark: string;
  startDate: string;
  tentativeDate: string;
  salesValue: CellValue;
  displayAmount: CellValue;
  actualSales: CellValue;
}

export interface IncentiveSummaryRow {
  customerCount: CellValue;
  plannedSale: CellValue;
  incentiveType: string;
  value: CellValue;
  attachment: string;
}

export type IncentiveDetailType = "Distributor" | "Sales Team" | "Customer";

export interface IncentiveDetailRow {
  type: IncentiveDetailType;
  summary: string;
  no: CellValue;
  incentiveType: string;
  names: string;
}

export interface SummaryInputs {
  salesBudget: CellValue;
  salesPlanned: CellValue;
  budgetEligibility: CellValue;
  spendsEligibility: CellValue;
  rebates: CellValue;
  damages: CellValue;
  others: CellValue;
  focSupport: CellValue;
}

export interface Lsp {
  id: string;
  month: string;
  country: string;
  brand: string;
  status: LspStatus;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  approvedBy: string;
  approvedAt: string;
  approvalComment: string;
  tradeExpense: Record<TradeType, TradeRow[]>;
  tradeNotes: string;
  display: { selected: DisplayOutlet[] };
  incentive: { summary: IncentiveSummaryRow[]; details: IncentiveDetailRow[] };
  summaryInputs: SummaryInputs;
  internalComments: string;
}

export interface LspEditorContext {
  lsp: Lsp;
  editable: boolean;
  update: (updater: (draft: Lsp) => void) => void;
}
