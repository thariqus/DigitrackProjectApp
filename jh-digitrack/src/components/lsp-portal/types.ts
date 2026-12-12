export type LspStatus = "Draft" | "Submitted" | "Returned for Revision" | "Approved" | "Cancelled";

/** Beginning of Month: the month's plan. Mid-Month Addition: promotions added to an approved LSP, approved on their own. */
export type LspType = "Beginning of Month" | "Mid-Month Addition";

export type LspRole = "Brand Manager" | "DGM" | "Support";

export type TradeType =
  | "sellIn"
  | "foc"
  | "qps"
  | "marginSupport"
  | "sellOut"
  | "invoiceDiscount";

/** Region calculation logic (LSP Region); see `lsp_calculations.py`. */
export type QpsLogic = "Gift Qty from QPS Qty" | "Gift Qty by Remark";
export type MarginSupportLogic = "Cost less Revised Cost" | "A&P Support";

export interface RegionLogic {
  qpsLogic: QpsLogic;
  marginSupportLogic: MarginSupportLogic;
  /** The region's Margin Support rows have Group and Count of Customer (not in the KSA sheet). */
  msGroupColumns: boolean;
}

/** Editable cells keep the raw input string; calculations go through `num()`. */
export type CellValue = string | number;

export type TradeRow = Record<string, CellValue | undefined>;

/**
 * `customer`: Channel / Hierarchy / Customer Code / Customer Name, chosen from the LSP Customer master.
 * `article`: Article / FOC Article code and name, chosen from the brand's articles in the LSP PTT Cost master.
 * `price`: Original PTT / Cost of the chosen article and UOM ("From System"); typed in when the master has none.
 * `calc`: calculated, never sent (the server calculates it again).
 */
export type TradeColumnKind = "text" | "number" | "select" | "customer" | "article" | "price" | "calc";

/** Select columns take their choices from the portal context. */
export type SelectSource = "uoms" | "qpsUoms" | "qpsRemarks" | "marginSupportGroups";

export interface TradeColumn {
  key: string;
  label: string;
  kind: TradeColumnKind;
  source?: SelectSource;
  /** Shown only for this region logic. */
  only?: Partial<RegionLogic>;
  /** Label for a region logic (e.g. "Moving Cost" for A&P Support). */
  labels?: Partial<Record<QpsLogic | MarginSupportLogic, string>>;
  /** A number column the calculation fills for some rows (QPS Gift Qty); read-only then. */
  derived?: (row: TradeRow, logic: RegionLogic) => boolean;
  hint?: string;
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
  hierarchy: string;
  code: string;
  name: string;
  /** Group: the outlet's channel in the LSP Customer master. */
  channel: string;
  remark: string;
  startDate: string;
  tentativeDate: string;
  salesValue: CellValue;
  displayAmount: CellValue;
}

/** One row per incentive type, built from the details; Remarks and Attachment are entered here. */
export interface IncentiveSummaryRow extends SavedRow {
  incentiveType: string;
  nameCount: number;
  plannedSale: number;
  value: number;
  remarks: string;
  attachment: string;
}

export interface IncentiveDetailRow extends SavedRow {
  incentiveType: string;
  /** Distributor / No. of Customer: the customer picked from the LSP Customer master. */
  customerCode: string;
  name: string;
  /** Sales Team: the number of salesmen. */
  teamCount: CellValue;
  salesPlanned: CellValue;
  /** The Incentive amount. */
  value: CellValue;
  /** Incentive / Sales Planned x 100; typing either one fills the other. */
  pct: CellValue;
}

export interface SummaryInputs {
  salesBudget: CellValue;
  salesPlanned: CellValue;
  budgetEligibility: CellValue;
  /** % to Planned Sales; the Summary also lets the user type Spends Eligibility, which sets this %. */
  plannedSalesPct: CellValue;
  rebates: CellValue;
  damages: CellValue;
  nearExp: CellValue;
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
  type: LspType;
  /** Mid-Month Addition: the approved LSP it adds to. */
  parentId: string;
  status: LspStatus;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  submittedAt: string;
  approvedBy: string;
  approvedAt: string;
  approvalComment: string;
  lspSpend: number;
  /** Sales Budget and Sales Planned of the Summary (a Mid-Month Addition: its LSP's, in the list). */
  salesBudget: number;
  salesPlanned: number;
  task: LspTask | null;
  distributor: LspDistributor;
}

/** The last email of an approved LSP to its distributor (the JH Emails log). */
export interface DistributorMail {
  status: "Sent" | "Pending" | "Failed";
  on: string;
  to: string;
}

/** The distributor of the LSP's Region and Brand (`LSP Distributor`); approved LSPs are emailed to it. */
export interface LspDistributor {
  /** null: no distributor mapped for the Region and Brand. */
  name: string | null;
  hasEmail: boolean;
  lastMail: DistributorMail | null;
}

/** The `LSP Target` of the LSP's Region / Brand / Month; it sets Sales Budget and Budget Eligibility. */
export interface LspTarget {
  budgetValue: number;
  budgetQty: number;
  budgetEligibility: number;
}

/** The Beginning of Month LSP and its Mid-Month Additions, with their saved spend. */
export interface RelatedLsp {
  id: string;
  type: LspType;
  status: LspStatus;
  tradeSpend: number;
  displaySpend: number;
  incentiveSpend: number;
  lspSpend: number;
}

export interface Lsp extends LspSummary {
  hasDraft: boolean;
  target: LspTarget | null;
  logic: RegionLogic;
  related: RelatedLsp[];
  /** Last day Mid-Month Additions are allowed ("2026-11-20"), "" without a cut-off. */
  midMonthCutoff: string;
  tradeExpense: Record<TradeType, TradeRow[]>;
  tradeNotes: string;
  display: { selected: DisplayOutlet[] };
  incentive: { summary: IncentiveSummaryRow[]; details: IncentiveDetailRow[] };
  summaryInputs: SummaryInputs;
  internalComments: string;
}

/** A customer from the `LSP Customer` master; rows pick Channel / Hierarchy / Customer from these. */
export interface LspCustomer {
  code: string;
  name: string;
  channel: string;
  hierarchy: string;
}

/** An article price from the `LSP PTT Cost` master (per region, brand, channel and UOM). */
export interface LspArticle {
  channel: string;
  code: string;
  name: string;
  uom: string;
  ptt: number;
  cost: number;
}

export interface PortalRegion extends RegionLogic {
  name: string;
}

export interface PortalContext {
  user: string;
  fullName: string;
  isBrandManager: boolean;
  isDgm: boolean;
  isSupport: boolean;
  brands: string[];
  countries: string[];
  regions: PortalRegion[];
  statuses: LspStatus[];
  uoms: string[];
  qpsUoms: string[];
  qpsRemarks: string[];
  displayTypes: string[];
  marginSupportGroups: string[];
  incentiveTypes: string[];
  midMonthCutoffDay: number;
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
