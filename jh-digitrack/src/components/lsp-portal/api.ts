import { toast } from "sonner";

import frappe from "@/utils/frappe-client";

import { TRADE_CONFIG, TRADE_TYPES } from "./constants";
import { defaultSummaryInputs } from "./utils";
import type {
  DisplayOutlet,
  IncentiveDetailRow,
  IncentiveDetailType,
  IncentiveSummaryRow,
  Lsp,
  LspArticle,
  LspCustomer,
  LspStatus,
  LspSummary,
  LspTask,
  PortalContext,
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

async function post<T>(method: string, params: Record<string, unknown>): Promise<T> {
  try {
    const res = await frappe.api.post(`${API_BASE}.${method}`, params);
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
  invoiceDiscount: "invoice_discount",
  foc: "foc",
  qps: "qps",
  sellOut: "sell_out",
  marginSupport: "margin_support",
};

const SUMMARY_KEYS = Object.keys(defaultSummaryInputs()) as (keyof SummaryInputs)[];

/** Calculated columns are set on the server (`_calc_trade_rows` and the record's server script); they are never sent. */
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

function mapSummary(d: Doc): LspSummary {
  return {
    id: str(d.name),
    month: str(d.month_label),
    monthDate: str(d.lsp_month),
    country: str(d.country),
    brand: str(d.brand),
    status: (d.lsp_status as LspStatus) || "Draft",
    createdBy: str(d.owner_name || d.owner),
    createdAt: iso(d.creation),
    updatedAt: iso(d.modified),
    submittedAt: iso(d.submitted_on),
    approvedBy: str(d.approved_by_name || d.approved_by),
    approvedAt: iso(d.approved_on),
    approvalComment: str(d.dgm_comment),
    lspSpend: Number(d.lsp_spend) || 0,
    task: mapTask(d.task as Row | null),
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

  return {
    ...mapSummary(d),
    hasDraft: Boolean(d.has_draft),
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
          group: str(r.customer_group),
          hierarchy: str(r.hierarchy),
          channel: str(r.channel),
          remark: str(r.remark),
          startDate: str(r.start_date),
          tentativeDate: str(r.tentative_date),
          salesValue: cellValue(r.sales_value),
          displayAmount: cellValue(r.display_amount),
          actualSales: cellValue(r.actual_sales),
        })
      ),
    },
    incentive: {
      summary: rows("incentive_summary").map(
        (r): IncentiveSummaryRow => ({
          rowName: (r.name as string) || undefined,
          customerCount: cellValue(r.customer_count),
          plannedSale: cellValue(r.planned_sale),
          incentiveType: str(r.incentive_type),
          value: cellValue(r.value),
          attachment: str(r.attachment),
        })
      ),
      details: rows("incentive_details").map(
        (r): IncentiveDetailRow => ({
          rowName: (r.name as string) || undefined,
          type: ((r.recipient_type as string) || "Customer") as IncentiveDetailType,
          summary: str(r.summary),
          no: cellValue(r.count),
          incentiveType: str(r.incentive_type),
          names: str(r.names),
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
        customer_group: r.group,
        hierarchy: r.hierarchy,
        channel: r.channel,
        remark: r.remark,
        start_date: r.startDate || null,
        tentative_date: r.tentativeDate || null,
        sales_value: n(r.salesValue),
        display_amount: n(r.displayAmount),
        actual_sales: n(r.actualSales),
      })
    ),
    incentive_summary: lsp.incentive.summary.map((r) =>
      withName(r.rowName, {
        customer_count: n(r.customerCount),
        planned_sale: n(r.plannedSale),
        incentive_type: r.incentiveType,
        value: n(r.value),
        attachment: r.attachment || null,
      })
    ),
    incentive_details: lsp.incentive.details.map((r) =>
      withName(r.rowName, {
        recipient_type: r.type,
        summary: r.summary,
        count: n(r.no),
        incentive_type: r.incentiveType,
        names: r.names,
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
      brands: (c.brands as string[]) ?? [],
      countries: (c.countries as string[]) ?? [],
      statuses: ((c.statuses as LspStatus[]) ?? []),
      uoms: (c.uoms as string[]) ?? [],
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

  /** Article prices of one country from the `LSP PTT Cost` master. */
  getArticles: async (country: string): Promise<LspArticle[]> =>
    (await get<Row[]>("get_articles", { country })).map((r) => ({
      channel: str(r.channel),
      code: str(r.article_code),
      name: str(r.article_name),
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

  saveLsp: (lsp: Lsp) => post<Message>("save_lsp", { name: lsp.id, values: toRecordValues(lsp) }),
  submitLsp: (lsp: Lsp) => post<Message>("submit_lsp", { name: lsp.id, values: toRecordValues(lsp) }),
  cancelLsp: (name: string, comment: string) => post<Message>("cancel_lsp", { name, comment }),
  approveLsp: (name: string, comment: string) => post<Message>("approve_lsp", { name, comment }),
  returnLsp: (name: string, comment: string) => post<Message>("return_lsp", { name, comment }),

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
