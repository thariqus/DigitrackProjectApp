import { toast } from "sonner";

import frappe from "@/utils/frappe-client";

import { BEGINNING_OF_MONTH, MS_STANDARD, QPS_FROM_QTY, TRADE_CONFIG, TRADE_TYPES } from "./constants";
import { defaultSummaryInputs } from "./utils";
import type {
  DisplayOutlet,
  IncentiveDetailRow,
  IncentiveSummaryRow,
  Lsp,
  DistributorMail,
  LspArticle,
  LspCustomer,
  LspDistributor,
  LspStatus,
  LspSummary,
  LspTask,
  LspType,
  MarginSupportLogic,
  PortalContext,
  PortalRegion,
  QpsLogic,
  RelatedLsp,
  SummaryInputs,
  TradeColumn,
  TradeRow,
  TradeType,
} from "./types";

/**
 * LSP Portal API (`jh_digitrack.api.lsp_portal`), which runs the Flow Engine flow
 * `jh_lsp_approval`, and the mapping between the `Local Sales Promotion` record
 * (snake_case fields, child tables) and the portal's `Lsp` shape.
 */

const API_BASE = "jh_digitrack.api.lsp_portal";
/** The distributor Excel and email of approved LSPs. */
const DISTRIBUTOR_API = "jh_digitrack.api.lsp_distributor";

/** `shown`: the error message was already toasted by the shared Frappe client. */
export class LspApiError extends Error {
  shown: boolean;
  constructor(message: string, shown: boolean) {
    super(message);
    this.shown = shown;
  }
}

function toApiError(error: unknown): LspApiError {
  if (error instanceof LspApiError) return error;
  // The client's interceptor toasts `_server_messages` errors and then the call fails with a TypeError
  if (error && typeof error === "object" && "httpStatus" in error) {
    const e = error as { message?: string; exception?: string };
    return new LspApiError(e.message || e.exception || "Something went wrong.", false);
  }
  return new LspApiError("", true);
}

/** Toast an API error unless the Frappe client already did. */
export function notifyError(error: unknown, fallback = "Something went wrong.") {
  const e = toApiError(error);
  if (!e.shown) toast.error(e.message || fallback);
}

async function get<T>(method: string, params?: Record<string, unknown>): Promise<T> {
  try {
    const res = await frappe.api.get(`${API_BASE}.${method}`, params);
    return res.message as T;
  } catch (error) {
    throw toApiError(error);
  }
}

async function post<T>(method: string, params: Record<string, unknown>, base = API_BASE): Promise<T> {
  try {
    const res = await frappe.api.post(`${base}.${method}`, params);
    return res.message as T;
  } catch (error) {
    throw toApiError(error);
  }
}

// ---------------------------------------------------------------- record <-> portal mapping

type Row = Record<string, unknown>;
type Doc = Record<string, unknown>;

const str = (v: unknown) => (v === null || v === undefined ? "" : String(v));
/** Frappe datetimes ("2026-10-19 11:16:41.47") as ISO, so every browser parses them. */
const iso = (v: unknown) => str(v).replace(" ", "T");
/** Number cells are edited as text; empty stays empty instead of showing 0. */
const cellValue = (v: unknown) => (v === null || v === undefined ? "" : (v as string | number));

/** Portal column key -> child table fieldname (camelCase to snake_case, "group" is customer_group). */
const fieldOf = (key: string) =>
  key === "group" ? "customer_group" : key.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);

const TRADE_TABLE: Record<TradeType, string> = {
  sellIn: "sell_in",
  foc: "foc",
  qps: "qps",
  marginSupport: "margin_support",
  sellOut: "sell_out",
  invoiceDiscount: "invoice_discount",
};

const SUMMARY_KEYS = Object.keys(defaultSummaryInputs()) as (keyof SummaryInputs)[];

/** Calculated columns are set on the server (`lsp_calculations.py`); they are never sent. */
const inputColumns = (type: TradeType) => TRADE_CONFIG[type].columns.filter((c) => c.kind !== "calc");
const isNumeric = (c: TradeColumn) => c.kind === "number" || c.kind === "price";

function mapTask(t: Row | null | undefined): LspTask | null {
  if (!t) return null;
  return {
    name: str(t.name),
    step: t.step as LspTask["step"],
    assignedTo: (t.assigned_to as string) || null,
    assignedToName: (t.assigned_to_name as string) || null,
    isPool: Boolean(t.is_pool),
    dueOn: t.due_on ? iso(t.due_on) : null,
    slaStatus: (t.sla_status as string) || null,
    canEdit: Boolean(t.can_edit),
    canReview: Boolean(t.can_review),
  };
}

function mapDistributor(d: Row | null | undefined): LspDistributor {
  const mail = (d?.last_mail as Row | null | undefined) ?? null;
  return {
    name: (d?.name as string) || null,
    hasEmail: Boolean(d?.has_email),
    lastMail: mail ? { status: mail.status as DistributorMail["status"], on: iso(mail.on), to: str(mail.to) } : null,
  };
}

function mapSummary(d: Doc): LspSummary {
  return {
    id: str(d.name),
    month: str(d.month_label),
    monthDate: str(d.lsp_month),
    country: str(d.country),
    brand: str(d.brand),
    type: ((d.lsp_type as LspType) || BEGINNING_OF_MONTH),
    parentId: str(d.parent_lsp),
    status: (d.lsp_status as LspStatus) || "Draft",
    createdBy: str(d.owner_name || d.owner),
    createdAt: iso(d.creation),
    updatedAt: iso(d.modified),
    submittedAt: iso(d.submitted_on),
    approvedBy: str(d.approved_by_name || d.approved_by),
    approvedAt: iso(d.approved_on),
    approvalComment: str(d.dgm_comment),
    lspSpend: Number(d.lsp_spend) || 0,
    salesBudget: Number(d.sales_budget) || 0,
    salesPlanned: Number(d.sales_planned) || 0,
    task: mapTask(d.task as Row | null),
    distributor: mapDistributor(d.distributor as Row | null),
  };
}

function mapLsp(d: Doc): Lsp {
  const rows = (key: string) => ((d[key] as Row[] | undefined) ?? []);
  const tradeExpense = Object.fromEntries(
    TRADE_TYPES.map((type) => [
      type,
      rows(TRADE_TABLE[type]).map((r) => {
        const row: TradeRow = { rowName: (r.name as string) || undefined };
        TRADE_CONFIG[type].columns.forEach((c) => {
          if (c.kind !== "calc") row[c.key] = isNumeric(c) ? cellValue(r[fieldOf(c.key)]) : str(r[fieldOf(c.key)]);
        });
        return row;
      }),
    ])
  ) as Record<TradeType, TradeRow[]>;

  const logic = (d.logic as Row | undefined) ?? {};
  return {
    ...mapSummary(d),
    hasDraft: Boolean(d.has_draft),
    logic: {
      qpsLogic: ((logic.qps_logic as QpsLogic) || QPS_FROM_QTY),
      marginSupportLogic: ((logic.margin_support_logic as MarginSupportLogic) || MS_STANDARD),
      msGroupColumns: Boolean(Number(logic.ms_group_columns ?? 1)),
    },
    related: rows("related").map(
      (r): RelatedLsp => ({
        id: str(r.name),
        type: (r.lsp_type as LspType) || BEGINNING_OF_MONTH,
        status: (r.lsp_status as LspStatus) || "Draft",
        tradeSpend: Number(r.trade_spend) || 0,
        displaySpend: Number(r.display_spend) || 0,
        incentiveSpend: Number(r.incentive_spend) || 0,
        lspSpend: Number(r.lsp_spend) || 0,
      })
    ),
    midMonthCutoff: str(d.mid_month_cutoff),
    target: d.target
      ? {
          budgetValue: Number((d.target as Row).budget_value) || 0,
          budgetQty: Number((d.target as Row).budget_qty) || 0,
          budgetEligibility: Number((d.target as Row).budget_eligibility) || 0,
        }
      : null,
    tradeExpense,
    tradeNotes: str(d.trade_notes),
    display: {
      selected: rows("display_outlets").map(
        (r): DisplayOutlet => ({
          rowName: (r.name as string) || undefined,
          code: str(r.customer_code),
          name: str(r.customer_name),
          hierarchy: str(r.hierarchy),
          channel: str(r.channel),
          remark: str(r.remark),
          startDate: str(r.start_date),
          tentativeDate: str(r.tentative_date),
          salesValue: cellValue(r.sales_value),
          displayAmount: cellValue(r.display_amount),
        })
      ),
    },
    incentive: {
      summary: rows("incentive_summary").map(
        (r): IncentiveSummaryRow => ({
          rowName: (r.name as string) || undefined,
          incentiveType: str(r.incentive_type),
          nameCount: Number(r.name_count) || 0,
          plannedSale: Number(r.planned_sale) || 0,
          value: Number(r.value) || 0,
          remarks: str(r.remarks),
          attachment: str(r.attachment),
        })
      ),
      details: rows("incentive_details").map(
        (r): IncentiveDetailRow => ({
          rowName: (r.name as string) || undefined,
          incentiveType: str(r.incentive_type),
          customerCode: str(r.customer_code),
          name: str(r.recipient_name),
          teamCount: cellValue(r.team_count),
          salesPlanned: cellValue(r.sales_planned),
          value: cellValue(r.value),
          pct: cellValue(r.pct),
        })
      ),
    },
    summaryInputs: Object.fromEntries(
      SUMMARY_KEYS.map((k) => [k, cellValue(d[fieldOf(k)])])
    ) as unknown as SummaryInputs,
    internalComments: str(d.internal_comments),
  };
}

/** Empty number cells are sent as 0 (Currency / Int fields). */
const n = (v: unknown) => (v === "" || v === undefined || v === null ? 0 : v);
const withName = (rowName: string | undefined, row: Row) => (rowName ? { name: rowName, ...row } : row);

/** The Prepare step's editable values for save / submit. */
export function toRecordValues(lsp: Lsp): Row {
  const values: Row = {
    lsp_month: lsp.monthDate,
    country: lsp.country,
    brand: lsp.brand,
    trade_notes: lsp.tradeNotes,
    internal_comments: lsp.internalComments,
    display_outlets: lsp.display.selected.map((r) =>
      withName(r.rowName, {
        customer_code: r.code,
        customer_name: r.name,
        hierarchy: r.hierarchy,
        channel: r.channel,
        remark: r.remark,
        start_date: r.startDate || null,
        tentative_date: r.tentativeDate || null,
        sales_value: n(r.salesValue),
        display_amount: n(r.displayAmount),
      })
    ),
    // The server builds the summary from the details; only the type's Remarks and Attachment are input
    incentive_summary: lsp.incentive.summary.map((r) =>
      withName(r.rowName, {
        incentive_type: r.incentiveType,
        remarks: r.remarks,
        attachment: r.attachment || null,
      })
    ),
    incentive_details: lsp.incentive.details.map((r) =>
      withName(r.rowName, {
        incentive_type: r.incentiveType,
        customer_code: r.customerCode,
        recipient_name: r.name,
        team_count: n(r.teamCount),
        sales_planned: n(r.salesPlanned),
        value: n(r.value),
        pct: n(r.pct),
      })
    ),
  };
  TRADE_TYPES.forEach((type) => {
    values[TRADE_TABLE[type]] = lsp.tradeExpense[type].map((r) =>
      withName(
        r.rowName as string | undefined,
        Object.fromEntries(
          inputColumns(type).map((c) => [fieldOf(c.key), isNumeric(c) ? n(r[c.key]) : (r[c.key] ?? "")])
        )
      )
    );
  });
  SUMMARY_KEYS.forEach((k) => {
    values[fieldOf(k)] = n(lsp.summaryInputs[k]);
  });
  return values;
}

// ---------------------------------------------------------------- calls

type Message = { ok: boolean; message?: string };

export const lspApi = {
  getContext: async (): Promise<PortalContext> => {
    const c = await get<Row>("get_portal_context");
    return {
      user: str(c.user),
      fullName: str(c.full_name),
      isBrandManager: Boolean(c.is_brand_manager),
      isDgm: Boolean(c.is_dgm),
      isSupport: Boolean(c.is_support),
      brands: (c.brands as string[]) ?? [],
      countries: (c.countries as string[]) ?? [],
      regions: ((c.regions as Row[]) ?? []).map(
        (r): PortalRegion => ({
          name: str(r.name),
          qpsLogic: (r.qps_logic as QpsLogic) || QPS_FROM_QTY,
          marginSupportLogic: (r.margin_support_logic as MarginSupportLogic) || MS_STANDARD,
          msGroupColumns: Boolean(Number(r.ms_group_columns ?? 1)),
        })
      ),
      statuses: ((c.statuses as LspStatus[]) ?? []),
      uoms: (c.uoms as string[]) ?? [],
      qpsUoms: (c.qps_uoms as string[]) ?? [],
      qpsRemarks: (c.qps_remarks as string[]) ?? [],
      displayTypes: (c.display_types as string[]) ?? [],
      marginSupportGroups: (c.margin_support_groups as string[]) ?? [],
      incentiveTypes: (c.incentive_types as string[]) ?? [],
      midMonthCutoffDay: Number(c.mid_month_cutoff_day) || 0,
    };
  },

  /** Enabled customers of one country from the `LSP Customer` master. */
  getCustomers: async (country: string): Promise<LspCustomer[]> =>
    (await get<Row[]>("get_customers", { country })).map((r) => ({
      code: str(r.customer_code),
      name: str(r.customer_name),
      channel: str(r.channel),
      hierarchy: str(r.hierarchy),
    })),

  /** The brand's article prices of one region from the `LSP PTT Cost` master (per channel and UOM). */
  getArticles: async (country: string, brand: string): Promise<LspArticle[]> =>
    (await get<Row[]>("get_articles", { country, brand })).map((r) => ({
      channel: str(r.channel),
      code: str(r.article_code),
      name: str(r.article_name),
      uom: str(r.uom),
      ptt: Number(r.ptt) || 0,
      cost: Number(r.cost) || 0,
    })),

  listLsps: async (): Promise<LspSummary[]> => (await get<Doc[]>("get_lsps")).map(mapSummary),

  getLsp: async (name: string): Promise<Lsp> => mapLsp(await get<Doc>("get_lsp", { name })),

  /** Starts the flow; with `source` the new LSP is a copy of it. Returns the new LSP's name. */
  createLsp: async (fields: { monthDate: string; country: string; brand: string }, source?: string) => {
    const res = await post<{ name: string }>("create_lsp", {
      lsp_month: fields.monthDate,
      country: fields.country,
      brand: fields.brand,
      source,
    });
    return res.name;
  },

  /** Starts a Mid-Month Addition to an approved LSP. Returns the new LSP's name. */
  createMidMonth: async (parent: string) => (await post<{ name: string }>("create_mid_month", { parent })).name,

  saveLsp: (lsp: Lsp) => post<Message>("save_lsp", { name: lsp.id, values: toRecordValues(lsp) }),
  submitLsp: (lsp: Lsp) => post<Message>("submit_lsp", { name: lsp.id, values: toRecordValues(lsp) }),
  cancelLsp: (name: string, comment: string) => post<Message>("cancel_lsp", { name, comment }),
  approveLsp: (name: string, comment: string) => post<Message>("approve_lsp", { name, comment }),
  returnLsp: (name: string, comment: string) => post<Message>("return_lsp", { name, comment }),

  /** Downloads the distributor Excel of an approved LSP (no internal costs, no Summary). */
  downloadDistributorExcel: (name: string) => {
    const link = document.createElement("a");
    link.href = `/api/method/${DISTRIBUTOR_API}.download_distributor_excel?name=${encodeURIComponent(name)}`;
    link.click();
  },

  /** Emails an approved LSP to its distributor (again); returns the message and the distributor's new state. */
  sendToDistributor: async (name: string) => {
    const res = await post<{ message: string; distributor: Row }>("send_distributor_email", { name }, DISTRIBUTOR_API);
    return { message: res.message, distributor: mapDistributor(res.distributor) };
  },

  /** Uploads a file to the LSP record (private) and returns its URL for an attachment cell. */
  uploadAttachment: async (name: string, file: File): Promise<string> => {
    try {
      const res = await frappe.file.uploadFile(file, { isPrivate: true, otherData: { name } }, undefined, `${API_BASE}.upload_attachment`);
      const url = res?.data?.message?.file_url;
      if (!url) throw new LspApiError("", true);
      return url;
    } catch (error) {
      throw toApiError(error);
    }
  },
};
