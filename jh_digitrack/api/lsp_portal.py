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
from frappe.utils import get_fullname

DOCTYPE = "Local Sales Promotion"
FLOW_CODE = "jh_lsp_approval"
ROLE_BM = "LSP Brand Manager"
ROLE_DGM = "LSP DGM"
PORTAL_ROLES = {"System Manager", ROLE_BM, ROLE_DGM}

STEP_PREPARE = "prepare"
STEP_DGM = "dgm_review"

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


def _clean_values(values) -> dict:
    """Only the Prepare step's editable fields; child rows keep their ``name`` (an existing row)."""
    values = _parse(values)
    out = {}
    for key in EDITABLE_FIELDS:
        if key not in values:
            continue
        value = values[key]
        if key in INPUT_TABLES:
            value = [{k: v for k, v in (row or {}).items() if not k.startswith("__")} for row in value or []]
        out[key] = value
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
    the rest from the record type's Select options)."""
    roles = _require_portal_user()
    meta = frappe.get_meta(DOCTYPE)
    child_meta = frappe.get_meta("LSP Display Outlet")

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
        "countries": options(meta, "country") if meta else [],
        "statuses": options(meta, "lsp_status") if meta else [],
        "channels": options(child_meta, "channel") if child_meta else [],
        "uoms": options(frappe.get_meta("LSP Sell In"), "uom") if frappe.db.exists("DocType", "LSP Sell In") else [],
    }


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
    return out


@frappe.whitelist(methods=["POST"])
def create_lsp(lsp_month: str, country: str, brand: str, source: str | None = None):
    """Start the LSP flow for Month / Country / Brand. With ``source`` (Duplicate LSP) the new LSP
    starts with the source's Trade Expense, Display, Incentive and Summary inputs."""
    roles = _require_portal_user()
    if ROLE_BM not in roles and "System Manager" not in roles:
        frappe.throw(_("Only LSP Brand Managers can create an LSP."), frappe.PermissionError)
    flows = _flow_api("flows")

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

    result = flows.start_flow(flow_code=FLOW_CODE, values=values)
    return {"name": result.get("case_name"), "instance": result.get("instance"), "task": result.get("first_task")}


@frappe.whitelist(methods=["POST"])
def save_lsp(name: str, values=None):
    """Save the Brand Manager's work as a draft of the Prepare task."""
    _require_portal_user()
    tasks = _flow_api("tasks")
    task = _get_open_task(name, STEP_PREPARE)
    tasks.save_draft(task=task, values=_clean_values(values))
    return {"ok": True}


@frappe.whitelist(methods=["POST"])
def submit_lsp(name: str, values=None):
    """Submit for DGM approval (writes the values to the record, the flow sets the status)."""
    _require_portal_user()
    tasks = _flow_api("tasks")
    task = _get_open_task(name, STEP_PREPARE)
    result = tasks.complete_task(task=task, action="submit", values=_clean_values(values))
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
