"""Distributor Excel of an approved LSP, emailed to the LSP's distributor (business mail and clarifications,
Dec 2026).

- The distributor of an LSP is the ``LSP Distributor`` of its Region and Brand (the Distributor Mapping,
  maintained by LSP Support). One LSP is one Region and Brand, so one approved LSP is one email with one file.
- When an LSP is approved (the flow's "Mark Approved" step saves the record), its file is emailed to the
  distributor's To addresses, with the distributor's CC addresses and the LSP's Brand Manager in CC. A
  Mid-Month Addition sends only its own (added) lines. Subject and body: JH Email Template ``TEMPLATE``.
- No distributor mapped or no To address: nothing is sent; the portal flags the LSP and Brand Managers, DGMs
  and LSP Support can download the file or send it again once the mapping is complete.
- The file has the sheets Trade Expense, Display Summary and Incentive Summary, without the Identifier column,
  internal costs (FOC Cost / Sales Exp / Spend / % Spend; Margin Support costs, margin, spend and revenue)
  or the Summary sheet. Tables and sheets without rows are left out. The internal export is unchanged.

Trade Expense columns follow ``TRADE_CONFIG`` in ``jh-digitrack/src/components/lsp-portal/constants.ts``.
"""

import io
import os
import re

import frappe
from frappe import _
from frappe.utils import cint, escape_html, flt, format_datetime, getdate, now_datetime

from jh_digitrack.api import lsp_calculations as calc
from jh_digitrack.api.helpers.email import get_display_status, send_template_email
from jh_digitrack.jh_digitrack.doctype.lsp_distributor.lsp_distributor import email_list

DOCTYPE = "Local Sales Promotion"
DISTRIBUTOR = "LSP Distributor"
TEMPLATE = "LSP Approved to Distributor"
APPROVED = "Approved"
MID_MONTH = "Mid-Month Addition"
ROLES = {"System Manager", "LSP Brand Manager", "LSP DGM", "LSP Support"}

# ---------------------------------------------------------------- Trade Expense columns
# (fieldname, label); "only": shown when the region logic has it; "labels": label per region logic.
_CUSTOMERS = [("channel", "Channel"), ("hierarchy", "Hierarchy"), ("customer_code", "Customer Code"),
			  ("customer_name", "Customer Name")]
_ARTICLE = [("article_code", "Article Code"), ("article_name", "Article Name"), ("uom", "UOM")]
_COUNT = ("customer_count", "Count of Customer")

TRADE_TABLES = (
	("sell_in", "Sell In", [
		*_CUSTOMERS, *_ARTICLE, ("original_ptt", "Original PTT"), ("discount_ptt", "Offer PTT"),
		("difference", "Difference"), ("suggested_qty", "Suggested Qty"), ("total_spend", "Total Spend"),
		("sales_exp", "Revenue"), ("spend_pct", "% Spend"),
	]),
	# Not for the distributor: Cost, Sales Exp, Spend, % Spend
	("foc", "FOC", [
		*_CUSTOMERS, _COUNT, ("article_code", "Article Code"), ("article_name", "Article Name"),
		("foc_article_code", "FOC Article Code"), ("foc_article_name", "FOC Article Name"), ("uom", "UOM"),
		("original_ptt", "Original PTT"), ("net_ptt", "Net PTT"), ("suggested_qty", "Suggested Qty"),
		("foc_qty", "FOC Qty"), ("foc_scheme", "FOC Scheme"), ("total_qty", "Total Qty"),
		("foc_units", "Total FOC Qty"),
	]),
	("qps", "QPS", [
		*_CUSTOMERS, _COUNT, {"f": "qps_qty", "label": "QPS Qty", "only": "qps_from_qty"}, ("uom", "UOM"),
		("total_qty", "Total Qty"), ("avg_value", "Avg. PTT"), ("remark", "Remark"), ("remark_other", "Other Remark"),
		("gift_qty", "Gift Qty per Customer"), ("gift_value", "Gift Value"),
		{"f": "projected_value", "label": "Proj. Value", "labels": {calc.QPS_BY_REMARK: "Revenue"}},
		("total_spend", "Spend"), ("spend_pct", "% Spend"),
	]),
	# Not for the distributor: Cost (LC), A&P, Total Cost, Req. Margin % / Margin Support %, Revised Cost /
	# Moving Cost, Cost before A&P, Difference, Total Spend, Revenue / Sales Exp, % Spend
	("margin_support", "Margin Support", [
		("channel", "Channel"), {"f": "customer_group", "label": "Group", "only": "ms_group"},
		("hierarchy", "Hierarchy"), ("customer_code", "Customer Code"), ("customer_name", "Customer Name"),
		{"f": "customer_count", "label": "Count of Customer", "only": "ms_group"}, *_ARTICLE,
		{"f": "original_ptt", "label": "Original PTT", "labels": {calc.MS_AP: "Actual PTT"}},
		{"f": "discount_ptt", "label": "Offer PTT", "labels": {calc.MS_AP: "Discount PTT"}},
		("suggested_qty", "Suggested Qty"),
	]),
	("sell_out", "Sell Out", [
		*_CUSTOMERS, *_ARTICLE, ("original_ptt", "PTT"), ("original_rsp", "Original RSP"),
		("discount_rsp", "Offer RSP"), ("difference", "Difference"), ("suggested_qty", "Suggested Qty"),
		("sales_exp", "Revenue"), ("total_spend", "Total Spend"), ("spend_pct", "% Spend"),
	]),
	("invoice_discount", "Invoice Discount", [
		*_CUSTOMERS, _COUNT, ("invoice_value", "Inv. Value"), ("discount_pct", "Disc. %"),
		("sales_exp", "Revenue"), ("total_spend", "Total Spend"), ("spend_pct", "% Spend"),
	]),
)


def trade_columns(table: str, logic: dict) -> list[tuple[str, str]]:
	"""``(fieldname, label)`` of a Trade Expense table for the distributor, for the region's logic."""
	only = {
		"qps_from_qty": logic.get("qps_logic") == calc.QPS_FROM_QTY,
		"ms_group": bool(cint(logic.get("ms_group_columns"))),
	}
	active = {logic.get("qps_logic"), logic.get("margin_support_logic")}
	columns = next(c for t, _label, c in TRADE_TABLES if t == table)
	out = []
	for col in columns:
		if isinstance(col, tuple):
			out.append(col)
			continue
		if col.get("only") and not only[col["only"]]:
			continue
		label = next((v for k, v in (col.get("labels") or {}).items() if k in active), col["label"])
		out.append((col["f"], label))
	return out


# ---------------------------------------------------------------- distributor


def get_distributor(country: str | None, brand: str | None):
	"""The enabled LSP Distributor of a Region and Brand (brand compared without case), or None."""
	if not country or not brand:
		return None
	rows = frappe.get_all(
		DISTRIBUTOR,
		filters={"country": country, "disabled": 0},
		fields=["name", "brand", "distributor_name", "email_to", "email_cc"],
	)
	return next((r for r in rows if (r.brand or "").lower() == brand.lower()), None)


def mail_log(names: list[str]) -> dict:
	"""The last distributor email of each LSP (from the JH Emails log): ``{lsp: {status, on, to}}``."""
	if not names:
		return {}
	log, row = frappe.qb.DocType("JH Emails"), frappe.qb.DocType("Scheduled Emails")
	rows = (
		frappe.qb.from_(row)
		.join(log)
		.on(row.parent == log.name)
		.select(log.source_document, row.to, row.status, row.creation)
		.where(log.source_document.isin(names))
		.orderby(row.creation)
	).run(as_dict=True)
	now = now_datetime()
	return {
		r.source_document: {"status": get_display_status(r.status, r.creation, now), "on": r.creation, "to": r.to}
		for r in rows
	}


def distributor_info(lsp) -> dict:
	"""Distributor of an LSP (record or list row) for the portal: name, whether it has a To address, and the
	last email sent to it."""
	return distributor_infos([lsp])[lsp.get("name")]


def distributor_infos(lsps: list) -> dict:
	"""``distributor_info`` of several LSPs, by LSP name (two queries)."""
	mapping = {
		(r.country, (r.brand or "").lower()): r
		for r in frappe.get_all(DISTRIBUTOR, filters={"disabled": 0},
								fields=["country", "brand", "distributor_name", "email_to"])
	}
	log = mail_log([lsp.get("name") for lsp in lsps if lsp.get("lsp_status") == APPROVED])
	out = {}
	for lsp in lsps:
		dist = mapping.get((lsp.get("country"), (lsp.get("brand") or "").lower()))
		out[lsp.get("name")] = {
			"name": dist.distributor_name if dist else None,
			"has_email": bool(dist and email_list(dist.email_to)),
			"last_mail": log.get(lsp.get("name")),
		}
	return out


# ---------------------------------------------------------------- workbook


def file_name(doc) -> str:
	parts = ["LSP", doc.month_label or str(doc.lsp_month), doc.country, doc.brand]
	if doc.lsp_type == MID_MONTH:
		parts += ["Mid-Month", doc.name]
	return re.sub(r"[^A-Za-z0-9_-]+", "_", "_".join(p for p in parts if p)).strip("_") + ".xlsx"


def build_workbook(doc, distributor: str | None) -> bytes:
	"""The distributor Excel of an LSP (its own lines only)."""
	from openpyxl import Workbook

	wb = Workbook()
	wb.remove(wb.active)
	logic = calc.region_logic(doc.country)

	trade = [(label, table) for table, label, _c in TRADE_TABLES if doc.get(table)]
	if trade:
		sheet = _Sheet(wb, "Trade Expense", doc, distributor)
		for label, table in trade:
			columns = trade_columns(table, logic)
			sheet.table(label, _typed(table, columns), [[r.get(f) for f, _l in columns] for r in doc.get(table)])
		sheet.finish()

	if doc.display_outlets:
		sheet = _Sheet(wb, "Display Summary", doc, distributor)
		summary = doc.display_summary or []
		amount = sum(flt(r.display_amount) for r in summary)
		projection = sum(flt(r.sales_projection) for r in summary)
		sheet.table(
			"Display Summary",
			_typed("display_summary", [("channel", "Channel"), ("remark", "Display Type"),
									   ("outlet_count", "No. of Outlets"), ("display_amount", "Display Amount"),
									   ("sales_projection", "Sales Projection"), ("expense_pct", "Expense %")]),
			[[r.channel, r.remark, r.outlet_count, r.display_amount, r.sales_projection, r.expense_pct] for r in summary],
			total=["Total", "", sum(cint(r.outlet_count) for r in summary), amount, projection, calc.pct(amount, projection)],
		)
		columns = [("channel", "Group (Channel)"), ("hierarchy", "Hierarchy"), ("customer_code", "Customer Code"),
				   ("customer_name", "Customer Name"), ("remark", "Display Type"), ("start_date", "Start Date"),
				   ("tentative_date", "Tentative Date"), ("no_of_days", "No. of Days"),
				   ("sales_value", "Projected Sales Value"), ("display_amount", "Display Amount"), ("spend_pct", "% Spend")]
		sheet.table("Selected Outlets", _typed("display_outlets", columns),
					[[r.get(f) for f, _l in columns] for r in doc.display_outlets])
		sheet.finish()

	if doc.incentive_details:
		sheet = _Sheet(wb, "Incentive Summary", doc, distributor)
		summary = doc.incentive_summary or []
		planned = sum(flt(r.planned_sale) for r in summary)
		value = sum(flt(r.value) for r in summary)
		sheet.table(
			"Incentive Summary",
			[("No.", "int"), ("Incentive Type", "text"), ("No. of Names", "int"), ("Planned Sale", "money"),
			 ("Value", "money"), ("% to Sale", "pct"), ("Remarks", "text"), ("Attachment", "text")],
			[[i, r.incentive_type, r.name_count, r.planned_sale, r.value, r.pct_to_sale, r.remarks,
			  os.path.basename(r.attachment or "")] for i, r in enumerate(summary, 1)],
			total=["", "Total", sum(cint(r.name_count) for r in summary), planned, value, calc.pct(value, planned), "", ""],
		)
		columns = [("incentive_type", "Type of Incentive"), ("customer_code", "Customer Code"), ("recipient_name", "Name"),
				   ("team_count", "Count"), ("sales_planned", "Sales Planned"), ("value", "Incentive"), ("pct", "Incentive %")]
		sheet.table(
			"Incentive Details",
			_typed("incentive_details", columns),
			[[r.incentive_type, r.customer_code, r.recipient_name,
			  r.team_count if r.incentive_type == calc.SALES_TEAM else None, r.sales_planned, r.value, r.pct]
			 for r in doc.incentive_details],
		)
		sheet.finish()

	out = io.BytesIO()
	wb.save(out)
	return out.getvalue()


_KINDS = {"Currency": "money", "Float": "qty", "Int": "int", "Percent": "pct", "Date": "date"}


def _typed(table: str, columns: list[tuple[str, str]]) -> list[tuple[str, str]]:
	"""``(label, kind)`` of the columns, the kind from the child table's field type."""
	meta = frappe.get_meta(frappe.get_meta(DOCTYPE).get_field(table).options)
	return [(label, _KINDS.get((meta.get_field(f) or frappe._dict()).fieldtype, "text")) for f, label in columns]


class _Sheet:
	"""A sheet of the distributor file: the LSP block on top, then one titled table after the other."""

	TEAL = "174B57"
	FORMATS = {"money": "#,##0.00", "int": "#,##0", "pct": '0.00"%"', "date": "DD-MM-YYYY"}

	def __init__(self, wb, title: str, doc, distributor: str | None):
		from openpyxl.styles import Alignment, Border, Font, PatternFill, Side

		self.ws = wb.create_sheet(title)
		self.ws.sheet_view.showGridLines = False
		self.Alignment, self.Font = Alignment, Font
		side = Side(style="thin", color="C9D3D6")
		self.border = Border(left=side, right=side, top=side, bottom=side)
		self.head_fill = PatternFill("solid", fgColor=self.TEAL)
		self.total_fill = PatternFill("solid", fgColor="EEF3F4")
		self.widths: dict[int, float] = {}
		self.row = 1

		self.ws.cell(1, 1, "Approved Local Sales Promotion").font = Font(bold=True, size=14, color=self.TEAL)
		lsp = doc.name if doc.lsp_type != MID_MONTH else f"{doc.name} (Mid-Month Addition to {doc.parent_lsp})"
		info = [
			("Distributor", distributor or ""),
			("Month", doc.month_label or ""),
			("Region", doc.country),
			("Brand", doc.brand),
			("LSP", lsp),
			("Approved On", format_datetime(doc.approved_on, "dd-MM-yyyy") if doc.approved_on else ""),
		]
		for i, (label, value) in enumerate(info, 3):
			self.ws.cell(i, 1, label).font = Font(bold=True)
			self.ws.cell(i, 2, value)
		self.row = 3 + len(info) + 1

	def table(self, title: str, columns: list[tuple[str, str]], rows: list[list], total: list | None = None):
		ws, Font, Alignment = self.ws, self.Font, self.Alignment
		ws.cell(self.row, 1, title).font = Font(bold=True, size=12, color=self.TEAL)
		self.row += 1
		for c, (label, kind) in enumerate(columns, 1):
			cell = ws.cell(self.row, c, label)
			cell.font = Font(bold=True, color="FFFFFF")
			cell.fill = self.head_fill
			cell.border = self.border
			cell.alignment = Alignment(horizontal="right" if kind not in ("text", "date") else "left",
									   vertical="center", wrap_text=True, indent=1)
			self._fit(c, label, header=True)
		self.row += 1
		for values in rows + ([total] if total else []):
			is_total = total is not None and values is total
			for c, ((_label, kind), value) in enumerate(zip(columns, values), 1):
				cell = ws.cell(self.row, c, self._value(value, kind))
				cell.border = self.border
				if kind in self.FORMATS:
					cell.number_format = self._format(value, kind)
				cell.alignment = Alignment(horizontal="left" if kind in ("text", "date") else "right", vertical="top",
										   wrap_text=kind == "text", indent=1)
				if is_total:
					cell.font = Font(bold=True)
					cell.fill = self.total_fill
				self._fit(c, cell.value if kind == "text" else self._shown(value, kind))
			self.row += 1
		self.row += 1

	def finish(self):
		from openpyxl.utils import get_column_letter

		self.ws.column_dimensions["A"].width = max(self.widths.get(1, 0), 14)
		for c, width in self.widths.items():
			if c > 1:
				self.ws.column_dimensions[get_column_letter(c)].width = width
		setup = self.ws.page_setup
		setup.orientation = "landscape"
		setup.fitToWidth, setup.fitToHeight = 1, 0
		self.ws.sheet_properties.pageSetUpPr.fitToPage = True

	@staticmethod
	def _value(value, kind):
		if kind == "text":
			return "" if value is None else str(value)
		if kind == "date":
			return getdate(value) if value else None
		if value in (None, "") and kind == "int":
			return None
		return flt(value)

	@classmethod
	def _format(cls, value, kind):
		if kind == "qty":
			return "#,##0" if flt(value) == int(flt(value)) else "#,##0.00"
		return cls.FORMATS[kind]

	@staticmethod
	def _shown(value, kind):
		return f"{flt(value):,.2f}" if kind in ("money", "qty", "pct") else str(value or "")

	def _fit(self, column: int, text, header: bool = False):
		text = str(text or "")
		length = min(len(text), 18) if header else len(text)
		self.widths[column] = min(max(self.widths.get(column, 8), length + 4), 45)


# ---------------------------------------------------------------- email


def send_to_distributor(doc, sender: str | None = None) -> dict:
	"""Email the LSP's file to its distributor. ``{"sent": bool, "message": str}``; nothing is sent when no
	distributor is mapped or it has no To address."""
	dist = get_distributor(doc.country, doc.brand)
	if not dist:
		return {"sent": False, "message": _("No distributor is mapped for {0} / {1}.").format(doc.country, doc.brand)}
	to = email_list(dist.email_to)
	if not to:
		return {"sent": False, "message": _("Distributor {0} has no email address.").format(dist.distributor_name)}

	brand_manager = frappe.db.get_value("User", doc.owner, "email")
	cc = [e for e in dict.fromkeys(email_list(dist.email_cc) + [brand_manager]) if e and e not in to]
	month = getdate(doc.lsp_month)
	context = {
		"distributor_name": escape_html(dist.distributor_name),
		"month": month.strftime("%B"),
		"year": month.year,
		"region": escape_html(doc.country),
		"brand": escape_html(doc.brand),
		"lsp": doc.name,
		"mid_month": doc.lsp_type == MID_MONTH,
	}
	attachment = {"fname": file_name(doc), "fcontent": build_workbook(doc, dist.distributor_name)}
	sent = send_template_email(
		TEMPLATE, context, doc.name, to, cc=cc, sender=sender or frappe.session.user, attachments=[attachment]
	)
	if not sent:
		return {"sent": False, "message": _("The email to {0} could not be sent. See the Error Log.").format(
			dist.distributor_name)}
	return {"sent": True, "message": _("Emailed to {0} ({1}).").format(dist.distributor_name, ", ".join(to))}


def on_lsp_update(doc, method=None):
	"""doc_events: an LSP just approved is emailed to its distributor (in the background, after commit)."""
	if doc.lsp_status == APPROVED and doc.has_value_changed("lsp_status"):
		frappe.enqueue(
			"jh_digitrack.api.lsp_distributor.send_on_approval",
			queue="short",
			name=doc.name,
			enqueue_after_commit=True,
		)


def send_on_approval(name: str):
	doc = frappe.get_doc(DOCTYPE, name)
	if doc.lsp_status != APPROVED:
		return
	result = send_to_distributor(doc, sender=doc.approved_by)
	if not result["sent"]:
		doc.add_comment("Comment", _("Not emailed to the distributor: {0}").format(result["message"]))


# ---------------------------------------------------------------- portal


def _approved_lsp(name: str):
	if not set(frappe.get_roles()) & ROLES:
		frappe.throw(_("You have no access to the LSP Portal."), frappe.PermissionError)
	doc = frappe.get_doc(DOCTYPE, name)
	doc.check_permission("read")
	if doc.lsp_status != APPROVED:
		frappe.throw(_("Only an approved LSP goes to the distributor."))
	return doc


@frappe.whitelist(methods=["GET"])
def download_distributor_excel(name: str):
	"""The distributor Excel of an approved LSP, as a download."""
	doc = _approved_lsp(name)
	dist = get_distributor(doc.country, doc.brand)
	frappe.local.response.filename = file_name(doc)
	frappe.local.response.filecontent = build_workbook(doc, dist.distributor_name if dist else None)
	frappe.local.response.type = "binary"
	frappe.local.response.display_content_as = "attachment"


@frappe.whitelist(methods=["POST"])
def send_distributor_email(name: str):
	"""Email an approved LSP to its distributor (again)."""
	doc = _approved_lsp(name)
	result = send_to_distributor(doc)
	if not result["sent"]:
		frappe.throw(result["message"], title=_("Not Sent"))
	return {**result, "distributor": distributor_info(doc)}
