"""LSP Portal API: the portal's screens on top of the Flow Engine flow ``jh_lsp_approval``.

The workflow (steps, assignment, SLA, notifications) is the flow, synced from
``setup/flows/jh_lsp_approval.json`` on migrate; the record type is ``Local Sales Promotion``, whose
controller calculates every row and total (``lsp_calculations``). This module reads LSP records with
their open flow task and sends every change through Flow Engine's task API, so the flow's own
permission checks and status updates apply:

- create / Mid-Month Addition -> ``flows.start_flow`` (Prepare task for the Brand Manager who starts it)
- save    -> ``tasks.save_draft`` on the Prepare task (the record changes on submit)
- submit / cancel          -> ``tasks.complete_task`` on Prepare
- approve / return         -> ``tasks.complete_task`` on DGM Approval (claims a shared-queue task)

Access: Brand Managers work on the LSPs they created; DGMs approve; LSP Support views every LSP and
exports approved ones. Regions and brands are limited with User Permissions on LSP Region / LSP Brand
(none = all). Works only on sites where flow_engine and the flow are installed.
"""

import json

import frappe
from frappe import _
from frappe.utils import cint, get_fullname, getdate

from jh_digitrack.api import lsp_calculations as calc
from jh_digitrack.api.lsp_distributor import distributor_info, distributor_infos
from jh_digitrack.jh_digitrack.doctype.local_sales_promotion.local_sales_promotion import (
	BEGINNING_OF_MONTH,
	MID_MONTH,
	check_cutoff,
	cutoff_date,
)
from jh_digitrack.jh_digitrack.doctype.lsp_settings.lsp_settings import options as setting_options

DOCTYPE = "Local Sales Promotion"
FLOW_CODE = "jh_lsp_approval"
ROLE_BM = "LSP Brand Manager"
ROLE_DGM = "LSP DGM"
ROLE_SUPPORT = "LSP Support"
PORTAL_ROLES = {"System Manager", ROLE_BM, ROLE_DGM, ROLE_SUPPORT}

STEP_PREPARE = "prepare"
STEP_DGM = "dgm_review"

TRADE_TABLES = calc.TRADE_TABLES
INPUT_TABLES = (*TRADE_TABLES, "display_outlets", "incentive_details", "incentive_summary")
# Tables whose rows carry an article priced from the LSP PTT Cost master
PRICED_TABLES = ("sell_in", "sell_out", "foc", "margin_support")
SUMMARY_INPUTS = (
	"sales_budget", "sales_planned", "budget_eligibility", "planned_sales_pct",
	"rebates", "damages", "near_exp", "others", "foc_support",
)
HEADER_FIELDS = ("lsp_month", "country", "brand")
# What the Brand Manager may change on the Prepare step (the rest is read-only or calculated).
# A Mid-Month Addition only adds promotions: its month, region, brand and Summary are its LSP's.
EDITABLE_FIELDS = (*HEADER_FIELDS, *INPUT_TABLES, "trade_notes", *SUMMARY_INPUTS, "internal_comments")
MID_MONTH_EDITABLE = (*INPUT_TABLES, "trade_notes", "internal_comments")
SPEND_FIELDS = ("trade_spend", "display_spend", "incentive_spend", "lsp_spend")
LIST_FIELDS = (
	"name", "lsp_month", "month_label", "country", "brand", "lsp_type", "parent_lsp", "lsp_status", "owner",
	"creation", "modified", "submitted_on", "approved_by", "approved_on", "dgm_comment", "lsp_spend",
	"sales_budget", "sales_planned", "flow_instance", "flow_status",
)
CHILD_SKIP = {"parent", "parentfield", "parenttype", "doctype", "owner", "creation", "modified", "modified_by",
			  "docstatus"}


# ---------------------------------------------------------------- access


def _require_portal_user() -> set:
	user = frappe.session.user
	if not user or user == "Guest":
		frappe.throw(_("Please log in."), frappe.PermissionError)
	roles = set(frappe.get_roles(user))
	if not roles & PORTAL_ROLES:
		frappe.throw(_("You have no access to the LSP Portal."), frappe.PermissionError)
	return roles


def _require_brand_manager(roles: set):
	if ROLE_BM not in roles and "System Manager" not in roles:
		frappe.throw(_("Only LSP Brand Managers can create an LSP."), frappe.PermissionError)


def _allowed(doctype: str) -> set | None:
	"""Values of ``doctype`` the user is limited to by User Permissions, None when not limited."""
	if "System Manager" in frappe.get_roles():
		return None
	perms = frappe.permissions.get_user_permissions(frappe.session.user).get(doctype) or []
	values = {
		p.get("doc") for p in perms if not p.get("applicable_for") or p.get("applicable_for") == DOCTYPE
	}
	return values or None


def _regions() -> list[dict]:
	"""Enabled LSP Regions the user may work in, with their calculation logic."""
	if not frappe.db.exists("DocType", "LSP Region"):
		return []
	allowed = _allowed("LSP Region")
	rows = frappe.get_all(
		"LSP Region",
		filters={"disabled": 0},
		fields=["name", "qps_logic", "margin_support_logic", "ms_group_columns"],
		order_by="name asc",
	)
	return [r for r in rows if allowed is None or r.name in allowed]


def _brands() -> list[str]:
	allowed = _allowed("LSP Brand")
	brands = frappe.get_all("LSP Brand", pluck="name", order_by="name asc")
	return [b for b in brands if allowed is None or b in allowed]


def _check_region_brand(country: str, brand: str | None = None):
	if country not in {r.name for r in _regions()}:
		frappe.throw(_("You have no access to region {0}, or it is not an enabled LSP Region.").format(country),
					 frappe.PermissionError)
	if brand is not None and brand not in _brands():
		frappe.throw(_("You have no access to brand {0}.").format(brand), frappe.PermissionError)


def _flow_api(module: str):
	"""``flow_engine.api.tasks`` / ``flow_engine.api.flows``; the portal needs flow_engine on the site."""
	if "flow_engine" not in frappe.get_installed_apps() or not frappe.db.exists("Flow Definition", FLOW_CODE):
		frappe.throw(_("The LSP approval flow is not set up on this site."), title=_("Flow Engine Missing"))
	return frappe.get_module(f"flow_engine.api.{module}")


def _parse(values) -> dict:
	if isinstance(values, str):
		values = json.loads(values or "{}")
	return values or {}


def _read_doc(name: str):
	doc = frappe.get_doc(DOCTYPE, name)
	doc.check_permission("read")
	return doc


# ---------------------------------------------------------------- masters


def _get_target(country: str | None, brand: str | None, lsp_month) -> dict | None:
	"""The LSP Target of Region / Brand / Month, if the target master has one."""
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


def _articles(country: str | None, brand: str | None) -> list[dict]:
	"""Enabled articles of a region's brand from the LSP PTT Cost master, with their price per channel and UOM."""
	if not (country and brand) or not frappe.db.exists("DocType", "LSP PTT Cost"):
		return []
	return frappe.get_all(
		"LSP PTT Cost",
		filters={"country": country, "brand": brand, "disabled": 0},
		fields=["channel", "article_code", "article_name", "uom", "ptt", "cost"],
		order_by="article_name asc, uom asc",
		limit_page_length=0,
	)


def _is_specific(code, name) -> bool:
	return bool(code or name) and calc.SELECT_ALL not in (code, name)


def _apply_prices(values: dict, country: str | None, brand: str | None):
	"""Original PTT and Cost are "From System": the LSP PTT Cost price of the row's channel, article and
	UOM. FOC Cost is the price of the free (FOC) article, the bought article when none is chosen. When the
	article is "Select All" or the master has no price (or a zero price) for it, the price is typed in and
	the row is marked ``manual_price``; submit refuses a missing price."""
	if not any(values.get(t) for t in PRICED_TABLES):
		return
	prices = {
		(a.channel, a.article_code, a.article_name, a.uom): a for a in _articles(country, brand)
		if a.ptt > 0 or a.cost > 0
	}

	def price(row, prefix=""):
		code, name = row.get(f"{prefix}article_code"), row.get(f"{prefix}article_name")
		if not _is_specific(code, name):
			return None
		return prices.get((row.get("channel"), code, name, row.get("uom")))

	for table in PRICED_TABLES:
		for row in values.get(table) or []:
			if not (row.get("article_code") or row.get("article_name")):
				row["manual_price"] = 0
				continue
			bought = price(row)
			if table == "foc":
				free = price(row, "foc_") if row.get("foc_article_code") or row.get("foc_article_name") else bought
				found = {"original_ptt": bought and bought.ptt, "cost": free and free.cost}
			else:
				found = {"original_ptt": bought and bought.ptt, **({"cost": bought and bought.cost} if table == "margin_support" else {})}
			manual = False
			for field, value in found.items():
				if value and value > 0:
					row[field] = value
				else:
					manual = True
			row["manual_price"] = 1 if manual else 0


def _settings() -> dict:
	if not frappe.db.exists("DocType", "LSP Settings"):
		return {"mid_month_cutoff_day": 0, "qps_remarks": [], "display_types": [], "margin_support_groups": []}
	s = frappe.get_cached_doc("LSP Settings")
	return {
		"mid_month_cutoff_day": cint(s.mid_month_cutoff_day),
		"qps_remarks": setting_options(s.qps_remarks),
		"display_types": setting_options(s.display_types),
		"margin_support_groups": setting_options(s.margin_support_groups),
	}


# ---------------------------------------------------------------- values


def _strip_rows(rows) -> list[dict]:
	return [{k: v for k, v in (row or {}).items() if not str(k).startswith("__")} for row in rows or []]


def _calculated_tables(header: dict, values: dict) -> dict:
	"""The input tables with their calculated columns (trade rows, display days, incentive summary)."""
	work = {**header, **{t: values[t] for t in INPUT_TABLES if t in values}}
	logic = calc.region_logic(header.get("country"))
	calc.calc_trade_rows(work, logic)
	calc.calc_display(work)
	if "incentive_details" in values:
		calc.calc_incentive(work)
	return {t: work[t] for t in INPUT_TABLES if t in work}


def _clean_values(name: str, values) -> dict:
	"""Only the Prepare step's editable fields; child rows keep their ``name`` (an existing row).
	A changed region / brand must be one the user may use; the target's budget overrides the client's."""
	values = _parse(values)
	record = frappe.db.get_value(DOCTYPE, name, [*HEADER_FIELDS, "lsp_type"], as_dict=True) or frappe._dict()
	mid_month = record.lsp_type == MID_MONTH
	editable = MID_MONTH_EDITABLE if mid_month else EDITABLE_FIELDS
	out = {}
	for key in editable:
		if key in values:
			out[key] = _strip_rows(values[key]) if key in INPUT_TABLES else values[key]
	header = {**record, **{k: out[k] for k in HEADER_FIELDS if k in out}}
	if any(header.get(k) != record.get(k) for k in ("country", "brand")):
		_check_region_brand(header.get("country"), header.get("brand"))
	if not mid_month:
		_apply_target(out, _get_target(header.get("country"), header.get("brand"), header.get("lsp_month")))
	_apply_prices(out, header.get("country"), header.get("brand"))
	out.update(_calculated_tables(header, out))
	return out


def _copy_rows(doc, tables) -> dict:
	return {
		t: [{k: v for k, v in row.as_dict().items() if k not in CHILD_SKIP and k not in ("name", "idx")}
			for row in doc.get(t) or []]
		for t in tables
	}


# ---------------------------------------------------------------- flow tasks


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
		**{f: row.get(f) for f in LIST_FIELDS},
		"lsp_type": row.get("lsp_type") or BEGINNING_OF_MONTH,
		"owner_name": get_fullname(row.owner),
		"approved_by_name": get_fullname(row.approved_by) if row.approved_by else None,
		"task": _task_info(task, roles),
	}


def _get_open_task(name: str, step: str) -> str:
	_read_doc(name)
	task = _open_tasks([name]).get(name)
	if not task or task.node_key != step:
		label = _("Prepare LSP") if step == STEP_PREPARE else _("DGM Approval")
		frappe.throw(
			_("LSP {0} is not waiting for {1}. Refresh the page to see its current status.").format(name, label),
			title=_("Not Allowed"),
		)
	return task.name


def _related(doc) -> list[dict]:
	"""The Beginning of Month LSP and its Mid-Month Additions (not cancelled), with their spend, for the
	Summary's Beginning of Month / Mid-Month / consolidated columns."""
	root = doc.parent_lsp if doc.lsp_type == MID_MONTH else doc.name
	rows = frappe.get_all(
		DOCTYPE,
		or_filters=[["name", "=", root], ["parent_lsp", "=", root]],
		fields=["name", "lsp_type", "lsp_status", "approved_on", "creation", *SPEND_FIELDS],
		order_by="creation asc",
		ignore_permissions=True,
	)
	return [r for r in rows if r.lsp_status != "Cancelled"]


# ---------------------------------------------------------------- read


@frappe.whitelist(methods=["GET"])
def get_portal_context():
	"""Who the user is in the portal, the regions and brands they may use, and the dropdown values."""
	roles = _require_portal_user()
	is_admin = "System Manager" in roles
	regions = _regions()
	settings = _settings()
	return {
		"user": frappe.session.user,
		"full_name": get_fullname(frappe.session.user),
		"is_brand_manager": ROLE_BM in roles or is_admin,
		"is_dgm": ROLE_DGM in roles or is_admin,
		"is_support": ROLE_SUPPORT in roles or is_admin,
		"flow_ready": "flow_engine" in frappe.get_installed_apps() and bool(frappe.db.exists("DocType", DOCTYPE)),
		"brands": _brands() if frappe.db.exists("DocType", "LSP Brand") else [],
		"countries": [r.name for r in regions],
		"regions": regions,
		"statuses": [o for o in (frappe.get_meta(DOCTYPE).get_field("lsp_status").options or "").split("\n") if o],
		"uoms": ["EA", "CTN"],
		"qps_uoms": ["CTN", "EA", "Value"],
		"incentive_types": list(calc.INCENTIVE_TYPES),
		**settings,
	}


@frappe.whitelist(methods=["GET"])
def get_customers(country: str):
	"""Enabled customers of one region from the LSP Customer master, for the Channel / Hierarchy /
	Customer dropdowns of the Trade Expense, Display and Incentive rows."""
	_require_portal_user()
	_check_region_brand(country)
	return frappe.get_all(
		"LSP Customer",
		filters={"country": country, "disabled": 0},
		fields=["customer_code", "customer_name", "channel", "hierarchy"],
		order_by="customer_name asc",
		limit_page_length=0,
	)


@frappe.whitelist(methods=["GET"])
def get_articles(country: str, brand: str):
	"""The brand's enabled articles of a region from the LSP PTT Cost master (per channel and UOM), for the
	Article dropdowns and the Original PTT / Cost of the LSP's rows."""
	_require_portal_user()
	_check_region_brand(country, brand)
	return _articles(country, brand)


@frappe.whitelist(methods=["GET"])
def get_lsps():
	"""Every LSP the user can read (Brand Managers: their own), newest first, with its open flow task."""
	roles = _require_portal_user()
	_flow_api("tasks")
	rows = frappe.get_list(DOCTYPE, fields=list(LIST_FIELDS), order_by="creation desc", limit_page_length=0)
	_parent_sales_planned(rows)
	tasks = _open_tasks([r.name for r in rows])
	distributors = distributor_infos(rows)
	return [{**_header(r, tasks.get(r.name), roles), "distributor": distributors[r.name]} for r in rows]


def _parent_sales_planned(rows):
	"""A Mid-Month Addition plans against its LSP's Summary: it shows that LSP's Sales Budget and Sales Planned."""
	parents = {r.parent_lsp for r in rows if r.lsp_type == MID_MONTH and r.parent_lsp}
	if not parents:
		return
	planning = {
		p.name: p for p in frappe.get_all(
			DOCTYPE, filters={"name": ["in", list(parents)]}, fields=["name", "sales_budget", "sales_planned"]
		)
	}
	for r in rows:
		parent = planning.get(r.parent_lsp) if r.lsp_type == MID_MONTH else None
		if parent:
			r.sales_budget, r.sales_planned = parent.sales_budget, parent.sales_planned


@frappe.whitelist(methods=["GET"])
def get_lsp(name: str):
	"""One LSP with all its tables. For the Brand Manager working on it, the saved draft of the
	Prepare task is laid over the record (drafts reach the record on submit)."""
	roles = _require_portal_user()
	_flow_api("tasks")
	doc = _read_doc(name)
	task = _open_tasks([name]).get(name)
	data = doc.as_dict(no_default_fields=False)

	out = _header(frappe._dict(data), task, roles)
	for key in (*INPUT_TABLES, "display_summary"):
		out[key] = [{k: v for k, v in row.items() if k not in CHILD_SKIP} for row in data.get(key) or []]
	for key in ("trade_notes", "internal_comments", *SUMMARY_INPUTS):
		out[key] = data.get(key)

	editable = MID_MONTH_EDITABLE if doc.lsp_type == MID_MONTH else EDITABLE_FIELDS
	if task and task.node_key == STEP_PREPARE and task.assigned_to == frappe.session.user and task.draft_data:
		out.update({k: v for k, v in _parse(task.draft_data).items() if k in editable})
		out["has_draft"] = True

	# An approved LSP keeps the budget it was approved with
	out["target"] = None
	if doc.lsp_type != MID_MONTH and out.get("lsp_status") not in ("Approved", "Cancelled"):
		out["target"] = _get_target(out.get("country"), out.get("brand"), out.get("lsp_month"))
		_apply_target(out, out["target"])
	out["logic"] = calc.region_logic(doc.country)
	out["related"] = _related(doc)
	cutoff = cutoff_date(doc.lsp_month) if doc.lsp_month else None
	out["mid_month_cutoff"] = cutoff
	out["distributor"] = distributor_info(doc)
	return out


# ---------------------------------------------------------------- flow actions


@frappe.whitelist(methods=["POST"])
def create_lsp(lsp_month: str, country: str, brand: str, source: str | None = None):
	"""Start the LSP flow for Month / Region / Brand. With ``source`` (Duplicate LSP) the new LSP
	starts with the source's Trade Expense, Display, Incentive and Summary inputs."""
	roles = _require_portal_user()
	_require_brand_manager(roles)
	flows = _flow_api("flows")
	_check_region_brand(country, brand)

	values = {"lsp_month": lsp_month, "country": country, "brand": brand, "lsp_type": BEGINNING_OF_MONTH}
	if source:
		src = _read_doc(source)
		values.update(_copy_rows(src, INPUT_TABLES))
		values["trade_notes"] = src.trade_notes
		if src.lsp_type != MID_MONTH:
			values.update({k: src.get(k) for k in SUMMARY_INPUTS})
	_apply_target(values, _get_target(country, brand, lsp_month))
	_apply_prices(values, country, brand)
	values.update(_calculated_tables(values, values))

	result = flows.start_flow(flow_code=FLOW_CODE, values=values)
	return {"name": result.get("case_name"), "instance": result.get("instance"), "task": result.get("first_task")}


@frappe.whitelist(methods=["POST"])
def create_mid_month(parent: str):
	"""Start a Mid-Month Addition to an approved LSP: new promotions approved by the DGM on their own,
	up to the cut-off day of the month (LSP Settings)."""
	roles = _require_portal_user()
	_require_brand_manager(roles)
	flows = _flow_api("flows")
	src = _read_doc(parent)
	if src.lsp_type == MID_MONTH or src.lsp_status != "Approved":
		frappe.throw(_("Promotions can only be added to an approved Beginning of Month LSP."))
	_check_region_brand(src.country, src.brand)
	check_cutoff(src.lsp_month)
	values = {
		"lsp_month": str(src.lsp_month),
		"country": src.country,
		"brand": src.brand,
		"lsp_type": MID_MONTH,
		"parent_lsp": src.name,
	}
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
	"""Submit for DGM approval (writes the values to the record, the flow sets the status). Refused while
	a price is missing, a Margin Support difference is negative or a row is incomplete."""
	_require_portal_user()
	tasks = _flow_api("tasks")
	task = _get_open_task(name, STEP_PREPARE)
	values = _clean_values(name, values)

	doc = frappe.get_doc(DOCTYPE, name)
	if doc.lsp_type == MID_MONTH:
		check_cutoff(doc.lsp_month)
	state = {**doc.as_dict(), **values}
	problems = calc.submit_problems(state, calc.region_logic(state.get("country")))
	if not any(state.get(t) for t in (*TRADE_TABLES, "display_outlets", "incentive_details")):
		problems.insert(0, _("Add at least one promotion (Trade Expense, Display or Incentive)."))
	if problems:
		frappe.throw("<br>".join(frappe.utils.escape_html(p) for p in problems), title=_("Correct the LSP First"))

	result = tasks.complete_task(task=task, action="submit", values=values)
	return {"ok": True, "message": result.get("message")}


@frappe.whitelist(methods=["POST"])
def cancel_lsp(name: str, comment: str):
	"""Cancel a draft or returned LSP for good (frees its Month / Region / Brand)."""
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
