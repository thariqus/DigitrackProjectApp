export type LspStatus = "Draft" | "Submitted" | "Returned for Revision" | "Approved" | "Cancelled";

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

/** Select columns take their choices from the portal context (the record type's Select options). */
export type SelectSource = "channels" | "uoms";

export interface TradeColumn {
  key: string;
  label: string;
  kind: TradeColumnKind;
  source?: SelectSource;
}

export interface TradeConfig {
  label: string;
  columns: TradeColumn[];
}

/** Child rows carry the Frappe row `rowName` once saved to the record, so edits keep the row. */
interface SavedRow {
  rowName?: string;
}

export interface DisplayOutlet extends SavedRow {
  group: string;
  hierarchy: string;
  code: string;
  name: string;
  channel: string;
  remark: string;
  startDate: string;
  tentativeDate: string;
  salesValue: CellValue;
  displayAmount: CellValue;
  actualSales: CellValue;
}

export interface IncentiveSummaryRow extends SavedRow {
  customerCount: CellValue;
  plannedSale: CellValue;
  incentiveType: string;
  value: CellValue;
  attachment: string;
}

export type IncentiveDetailType = "Distributor" | "Sales Team" | "Customer";

export interface IncentiveDetailRow extends SavedRow {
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

/** The LSP's open Flow Engine task: Prepare (Brand Manager) or DGM Approval. */
export interface LspTask {
  name: string;
  step: "prepare" | "dgm_review";
  assignedTo: string | null;
  assignedToName: string | null;
  isPool: boolean;
  dueOn: string | null;
  slaStatus: string | null;
  /** The current user may edit and submit (their own Prepare task). */
  canEdit: boolean;
  /** The current user may approve or return (their DGM task, or an unclaimed one in the DGM queue). */
  canReview: boolean;
}

/** An LSP in lists: the record's header fields and its open task. */
export interface LspSummary {
  id: string;
  /** "Oct 2026" */
  month: string;
  /** "2026-10-01" */
  monthDate: string;
  country: string;
  brand: string;
  status: LspStatus;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  submittedAt: string;
  approvedBy: string;
  approvedAt: string;
  approvalComment: string;
  lspSpend: number;
  task: LspTask | null;
}

export interface Lsp extends LspSummary {
  hasDraft: boolean;
  tradeExpense: Record<TradeType, TradeRow[]>;
  tradeNotes: string;
  display: { selected: DisplayOutlet[] };
  incentive: { summary: IncentiveSummaryRow[]; details: IncentiveDetailRow[] };
  summaryInputs: SummaryInputs;
  internalComments: string;
}

export interface PortalContext {
  user: string;
  fullName: string;
  isBrandManager: boolean;
  isDgm: boolean;
  brands: string[];
  countries: string[];
  statuses: LspStatus[];
  channels: string[];
  uoms: string[];
}

export interface LspEditorContext {
  lsp: Lsp;
  editable: boolean;
  update: (updater: (draft: Lsp) => void) => void;
  /** Save the Brand Manager's changes as a draft of the Prepare task now. */
  save: () => Promise<boolean>;
  saving: boolean;
  dirty: boolean;
}
