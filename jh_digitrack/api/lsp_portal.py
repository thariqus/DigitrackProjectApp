"""LSP Portal API: the portal's screens on top of the Flow Engine flow ``jh_lsp_approval``.

The workflow itself (steps, assignment, SLA, notifications, the ``Local Sales Promotion`` record
type and its server script) is set up in flow_engine by ``~/jh_lsp_flow/setup_jh_lsp.py``. This
module only reads LSP records with their open flow task, and sends every change through Flow
Engine's task API, so the flow's own permission checks, required fields and status updates apply:

- create  -> ``flows.start_flow`` (Prepare task for the Brand Manager who starts it)
- save    -> ``tasks.save_draft`` on the Prepare task (the record changes on submit)
- submit / cancel          -> ``tasks.complete_task`` on Prepare
- approve / return         -> ``tasks.complete_task`` on DGM Approval (claims a shared-queue task)

Works only on sites where flow_engine and the flow are installed.
"""

import json

import frappe
from frappe import _
from frappe.utils import cint, flt, get_fullname, getdate

DOCTYPE = "Local Sales Promotion"
FLOW_CODE = "jh_lsp_approval"
ROLE_BM = "LSP Brand Manager"
ROLE_DGM = "LSP DGM"
PORTAL_ROLES = {"System Manager", ROLE_BM, ROLE_DGM}

STEP_PREPARE = "prepare"
STEP_DGM = "dgm_review"
# LSP PTT Cost prices are per EA: FOC rows in this UOM take a manually entered Original PTT and Cost
MANUAL_PRICE_UOM = "CTN"

TRADE_TABLES = ("sell_in", "invoice_discount", "foc", "qps", "sell_out", "margin_support")
INPUT_TABLES = (*TRADE_TABLES, "display_outlets", "incentive_summary", "incentive_details")
SUMMARY_INPUTS = (
    "sales_budget", "sales_planned", "budget_eligibility", "spends_eligibility",
    "rebates", "damages", "others", "foc_support",
)
# What the Brand Manager may change on the Prepare step (the rest is read-only or calculated)
EDITABLE_FIELDS = (
    "lsp_month", "country", "brand", *INPUT_TABLES, "trade_notes", *SUMMARY_INPUTS, "internal_comments",
)
LIST_FIELDS = (
    "name", "lsp_month", "month_label", "country", "brand", "lsp_status", "owner", "creation", "modified",
    "submitted_on", "approved_by", "approved_on", "dgm_comment", "lsp_spend", "flow_instance", "flow_status",
)


def _require_portal_user() -> set:
    user = frappe.session.user
    if not user or user == "Guest":
        frappe.throw(_("Please log in."), frappe.PermissionError)
    roles = set(frappe.get_roles(user))
    if not roles & PORTAL_ROLES:
        frappe.throw(_("You have no access to the LSP Portal."), frappe.PermissionError)
    return roles


def _flow_api(module: str):
    """``flow_engine.api.tasks`` / ``flow_engine.api.flows``; the portal needs flow_engine on the site."""
    if "flow_engine" not in frappe.get_installed_apps() or not frappe.db.exists("Flow Definition", FLOW_CODE):
        frappe.throw(_("The LSP approval flow is not set up on this site."), title=_("Flow Engine Missing"))
    return frappe.get_module(f"flow_engine.api.{module}")


def _parse(values) -> dict:
    if isinstance(values, str):
        values = json.loads(values or "{}")
    return values or {}


def _master_countries() -> list[str]:
    """Countries that have enabled customers in the LSP Customer master."""
    if not frappe.db.exists("DocType", "LSP Customer"):
        return []
    return frappe.get_all(
        "LSP Customer", filters={"disabled": 0}, pluck="country", distinct=True, order_by="country asc"
    )


def _validate_country(country: str):
    if country not in _master_countries():
        frappe.throw(_("Country {0} has no customers in the LSP Customer master.").format(country))


def _get_target(country: str | None, brand: str | None, lsp_month) -> dict | None:
    """The LSP Target of Country / Brand / Month, if the target master has one."""
    if not (country and brand and lsp_month) or not frappe.db.exists("DocType", "LSP Target"):
        return None
    return frappe.db.get_value(
        "LSP Target",
        {"country": country, "brand": brand, "target_month": getdate(lsp_month)},
        ["budget_value", "budget_qty", "budget_eligibility"],
        as_dict=True,
    )


def _apply_target(values: dict, target: dict | None):
    """Sales Budget and Budget Eligibility come from the target when there is one."""
    if target:
        values["sales_budget"] = target.budget_value
        values["budget_eligibility"] = target.budget_eligibility


def _articles(country: str | None) -> list[dict]:
    """Enabled articles of a country from the LSP PTT Cost master, with their price per channel."""
    if not country or not frappe.db.exists("DocType", "LSP PTT Cost"):
        return []
    return frappe.get_all(
        "LSP PTT Cost",
        filters={"country": country, "disabled": 0},
        fields=["channel", "article_code", "article_name", "ptt", "cost"],
        order_by="article_name asc",
        limit_page_length=0,
    )


def _apply_prices(values: dict, country: str | None):
    """Original PTT and Cost are "From System": the LSP PTT Cost price of the row's channel and
    article (code and name: a code can also have a promotional line). FOC Cost is the price of the
    free (FOC) article, the bought article when none is chosen. The master prices are per EA, so
    FOC rows in CTN keep the Original PTT and Cost the Brand Manager entered."""
    if not (values.get("sell_in") or values.get("foc")):
        return
    prices = {(a.channel, a.article_code, a.article_name): a for a in _articles(country)}

    def price(row, prefix=""):
        return prices.get((row.get("channel"), row.get(f"{prefix}article_code"), row.get(f"{prefix}article_name")))

    for row in values.get("sell_in") or []:
        row["original_ptt"] = flt((price(row) or {}).get("ptt"))
    for row in values.get("foc") or []:
        if row.get("uom") == MANUAL_PRICE_UOM:
            continue
        row["original_ptt"] = flt((price(row) or {}).get("ptt"))
        free = price(row, "foc_") if row.get("foc_article_code") else price(row)
        row["cost"] = flt((free or {}).get("cost"))


def _qty_text(value) -> str:
    """6 -> "6", 1.5 -> "1.5" (for the FOC scheme "6+1")."""
    value = flt(value)
    return str(cint(value)) if value == cint(value) else str(value)


def _pct(part, whole) -> float:
    return round(flt(part) / flt(whole) * 100, 2) if flt(whole) else 0


def _calc_trade_rows(values: dict):
    """Sell In and FOC row calculations, the same as the record's server script. The flow's
    calculated fields (trade_spend) are evaluated before that script runs, so they are set here."""
    for row in values.get("sell_in") or []:
        qty, ptt = flt(row.get("suggested_qty")), flt(row.get("original_ptt"))
        row["difference"] = ptt - flt(row.get("discount_ptt"))
        row["total_spend"] = qty * row["difference"]
        row["sales_exp"] = qty * ptt
        row["spend_pct"] = _pct(row["total_spend"], row["sales_exp"])
    for row in values.get("foc") or []:
        qty, foc_qty, total_qty = flt(row.get("suggested_qty")), flt(row.get("foc_qty")), flt(row.get("total_qty"))
        row["foc_scheme"] = f"{_qty_text(qty)}+{_qty_text(foc_qty)}" if qty or foc_qty else ""
        row["foc_units"] = total_qty / (qty * foc_qty) if qty * foc_qty else 0
        row["sales_exp"] = total_qty * flt(row.get("original_ptt"))
        row["total_spend"] = row["foc_units"] * flt(row.get("cost"))
        row["spend_pct"] = _pct(row["total_spend"], row["sales_exp"])


def _clean_values(name: str, values) -> dict:
    """Only the Prepare step's editable fields; child rows keep their ``name`` (an existing row).
    A changed country must be in the LSP Customer master; the target's budget overrides the client's."""
    values = _parse(values)
    record = frappe.db.get_value(DOCTYPE, name, ["country", "brand", "lsp_month"], as_dict=True) or {}
    if "country" in values and values["country"] != record.get("country"):
        _validate_country(values["country"])
    out = {}
    for key in EDITABLE_FIELDS:
        if key not in values:
            continue
        value = values[key]
        if key in INPUT_TABLES:
            value = [{k: v for k, v in (row or {}).items() if not k.startswith("__")} for row in value or []]
        out[key] = value
    header = {**record, **{k: out[k] for k in ("country", "brand", "lsp_month") if k in out}}
    _apply_target(out, _get_target(header.get("country"), header.get("brand"), header.get("lsp_month")))
    _apply_prices(out, header.get("country"))
    _calc_trade_rows(out)
    return out


def _open_tasks(names: list[str]) -> dict:
    """Open flow task per LSP name (an LSP has at most one: Prepare or DGM Approval)."""
    if not names:
        return {}
    rows = frappe.get_all(
        "Flow Task",
        filters={"case_doctype": DOCTYPE, "case_name": ["in", names], "status": "Open"},
        fields=["name", "case_name", "node_key", "assigned_to", "is_pool", "due_on", "sla_status", "draft_data"],
        order_by="creation desc",
    )
    tasks = {}
    for row in rows:
        tasks.setdefault(row.case_name, row)
    return tasks


def _task_info(task, roles: set) -> dict | None:
    if not task:
        return None
    user = frappe.session.user
    claimable = task.is_pool and not task.assigned_to and ROLE_DGM in roles
    return {
        "name": task.name,
        "step": task.node_key,
        "assigned_to": task.assigned_to,
        "assigned_to_name": get_fullname(task.assigned_to) if task.assigned_to else None,
        "is_pool": task.is_pool,
        "due_on": task.due_on,
        "sla_status": task.sla_status,
        "can_edit": task.node_key == STEP_PREPARE and task.assigned_to == user,
        "can_review": task.node_key == STEP_DGM and (task.assigned_to == user or bool(claimable)),
    }


def _header(row, task, roles: set) -> dict:
    return {
        "name": row.name,
        "lsp_month": row.lsp_month,
        "month_label": row.month_label,
        "country": row.country,
        "brand": row.brand,
        "lsp_status": row.lsp_status,
        "owner": row.owner,
        "owner_name": get_fullname(row.owner),
        "creation": row.creation,
        "modified": row.modified,
        "submitted_on": row.submitted_on,
        "approved_by": row.approved_by,
        "approved_by_name": get_fullname(row.approved_by) if row.approved_by else None,
        "approved_on": row.approved_on,
        "dgm_comment": row.dgm_comment,
        "lsp_spend": row.lsp_spend,
        "flow_instance": row.flow_instance,
        "flow_status": row.flow_status,
        "task": _task_info(task, roles),
    }


def _get_open_task(name: str, step: str) -> str:
    task = _open_tasks([name]).get(name)
    if not task or task.node_key != step:
        label = _("Prepare LSP") if step == STEP_PREPARE else _("DGM Approval")
        frappe.throw(
            _("LSP {0} is not waiting for {1}. Refresh the page to see its current status.").format(name, label),
            title=_("Not Allowed"),
        )
    return task.name


@frappe.whitelist(methods=["GET"])
def get_portal_context():
    """Who the user is in the portal, and the dropdown values (brands from the LSP Brand master,
    countries from the LSP Customer master, the rest from the record type's Select options)."""
    roles = _require_portal_user()
    meta = frappe.get_meta(DOCTYPE)

    def options(m, fieldname):
        df = m.get_field(fieldname)
        return [o for o in (df.options or "").split("\n") if o] if df else []

    is_admin = "System Manager" in roles
    return {
        "user": frappe.session.user,
        "full_name": get_fullname(frappe.session.user),
        "is_brand_manager": ROLE_BM in roles or is_admin,
        "is_dgm": ROLE_DGM in roles or is_admin,
        "flow_ready": "flow_engine" in frappe.get_installed_apps() and bool(frappe.db.exists("DocType", DOCTYPE)),
        "brands": frappe.get_all("LSP Brand", pluck="name", order_by="name asc")
        if frappe.db.exists("DocType", "LSP Brand")
        else [],
        "countries": _master_countries(),
        "statuses": options(meta, "lsp_status") if meta else [],
        "uoms": options(frappe.get_meta("LSP Sell In"), "uom") if frappe.db.exists("DocType", "LSP Sell In") else [],
    }


@frappe.whitelist(methods=["GET"])
def get_customers(country: str):
    """Enabled customers of one country from the LSP Customer master, for the Channel /
    Hierarchy / Customer dropdowns of the LSP's Trade Expense and Display rows."""
    _require_portal_user()
    if not frappe.db.exists("DocType", "LSP Customer"):
        return []
    return frappe.get_all(
        "LSP Customer",
        filters={"country": country, "disabled": 0},
        fields=["customer_code", "customer_name", "channel", "hierarchy"],
        order_by="customer_name asc",
        limit_page_length=0,
    )


@frappe.whitelist(methods=["GET"])
def get_articles(country: str):
    """Enabled articles of a country from the LSP PTT Cost master, for the Article dropdowns and
    the Original PTT / Cost of the LSP's Sell In and FOC rows."""
    _require_portal_user()
    return _articles(country)


@frappe.whitelist(methods=["GET"])
def get_lsps():
    """Every LSP the user can read, newest first, with its open flow task."""
    roles = _require_portal_user()
    _flow_api("tasks")
    rows = frappe.get_list(DOCTYPE, fields=list(LIST_FIELDS), order_by="creation desc", limit_page_length=0)
    tasks = _open_tasks([r.name for r in rows])
    return [_header(r, tasks.get(r.name), roles) for r in rows]


@frappe.whitelist(methods=["GET"])
def get_lsp(name: str):
    """One LSP with all its tables. For the Brand Manager working on it, the saved draft of the
    Prepare task is laid over the record (drafts reach the record on submit)."""
    roles = _require_portal_user()
    _flow_api("tasks")
    doc = frappe.get_doc(DOCTYPE, name)
    doc.check_permission("read")
    task = _open_tasks([name]).get(name)
    data = doc.as_dict(no_default_fields=False)

    out = _header(frappe._dict({f: data.get(f) for f in LIST_FIELDS}), task, roles)
    for key in (*INPUT_TABLES, "display_summary"):
        out[key] = [
            {k: v for k, v in row.items() if k not in ("parent", "parentfield", "parenttype", "doctype", "owner",
                                                       "creation", "modified", "modified_by", "docstatus")}
            for row in data.get(key) or []
        ]
    for key in ("trade_notes", "internal_comments", *SUMMARY_INPUTS):
        out[key] = data.get(key)

    if task and task.node_key == STEP_PREPARE and task.assigned_to == frappe.session.user and task.draft_data:
        out.update({k: v for k, v in _parse(task.draft_data).items() if k in EDITABLE_FIELDS})
        out["has_draft"] = True

    # An approved LSP keeps the budget it was approved with
    out["target"] = None
    if out.get("lsp_status") not in ("Approved", "Cancelled"):
        out["target"] = _get_target(out.get("country"), out.get("brand"), out.get("lsp_month"))
        _apply_target(out, out["target"])
    return out


@frappe.whitelist(methods=["POST"])
def create_lsp(lsp_month: str, country: str, brand: str, source: str | None = None):
    """Start the LSP flow for Month / Country / Brand. With ``source`` (Duplicate LSP) the new LSP
    starts with the source's Trade Expense, Display, Incentive and Summary inputs."""
    roles = _require_portal_user()
    if ROLE_BM not in roles and "System Manager" not in roles:
        frappe.throw(_("Only LSP Brand Managers can create an LSP."), frappe.PermissionError)
    flows = _flow_api("flows")
    _validate_country(country)

    values = {"lsp_month": lsp_month, "country": country, "brand": brand}
    if source:
        src = frappe.get_doc(DOCTYPE, source)
        src.check_permission("read")
        child_skip = {"name", "idx", "parent", "parentfield", "parenttype", "doctype", "owner", "creation",
                      "modified", "modified_by", "docstatus"}
        for key in INPUT_TABLES:
            values[key] = [
                {k: v for k, v in row.as_dict().items() if k not in child_skip} for row in src.get(key) or []
            ]
        for key in ("trade_notes", *SUMMARY_INPUTS):
            values[key] = src.get(key)
    _apply_target(values, _get_target(country, brand, lsp_month))
    _apply_prices(values, country)
    _calc_trade_rows(values)

    result = flows.start_flow(flow_code=FLOW_CODE, values=values)
    return {"name": result.get("case_name"), "instance": result.get("instance"), "task": result.get("first_task")}


@frappe.whitelist(methods=["POST"])
def save_lsp(name: str, values=None):
    """Save the Brand Manager's work as a draft of the Prepare task."""
    _require_portal_user()
    tasks = _flow_api("tasks")
    task = _get_open_task(name, STEP_PREPARE)
    tasks.save_draft(task=task, values=_clean_values(name, values))
    return {"ok": True}


@frappe.whitelist(methods=["POST"])
def submit_lsp(name: str, values=None):
    """Submit for DGM approval (writes the values to the record, the flow sets the status)."""
    _require_portal_user()
    tasks = _flow_api("tasks")
    task = _get_open_task(name, STEP_PREPARE)
    result = tasks.complete_task(task=task, action="submit", values=_clean_values(name, values))
    return {"ok": True, "message": result.get("message")}


@frappe.whitelist(methods=["POST"])
def cancel_lsp(name: str, comment: str):
    """Cancel a draft or returned LSP for good (frees its Month / Country / Brand)."""
    _require_portal_user()
    tasks = _flow_api("tasks")
    task = _get_open_task(name, STEP_PREPARE)
    result = tasks.complete_task(task=task, action="cancel", comment=comment)
    return {"ok": True, "message": result.get("message")}


@frappe.whitelist(methods=["POST"])
def approve_lsp(name: str, comment: str | None = None):
    _require_portal_user()
    tasks = _flow_api("tasks")
    task = _get_open_task(name, STEP_DGM)
    result = tasks.complete_task(task=task, action="approve", comment=comment or None)
    return {"ok": True, "message": result.get("message")}


@frappe.whitelist(methods=["POST"])
def return_lsp(name: str, comment: str):
    _require_portal_user()
    tasks = _flow_api("tasks")
    task = _get_open_task(name, STEP_DGM)
    result = tasks.complete_task(task=task, action="return", comment=comment)
    return {"ok": True, "message": result.get("message")}


@frappe.whitelist(methods=["POST"])
def upload_attachment(name: str):
    """Multipart upload (field ``file``) for an Incentive attachment, attached to the LSP record.
    Put the returned ``file_url`` in the row and save."""
    _require_portal_user()
    tasks = _flow_api("tasks")
    task = _get_open_task(name, STEP_PREPARE)
    result = tasks.upload_attachment(task=task)
    return {"file_url": result.get("file_url"), "file_name": result.get("file_name")}
