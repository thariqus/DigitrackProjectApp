"""PDF of one ad-hoc request: title, description, amount, the approvers in level order with
the date each acted, attachments and the full history."""

import base64
import os

import frappe
from frappe.utils import fmt_money, format_datetime, now_datetime
from frappe.utils.pdf import get_pdf

from jh_digitrack.api.helpers.adhoc_text import to_plain

TEMPLATE = "jh_digitrack/templates/adhoc_request_pdf.html"
LOGO = ("public", "images", "jaleel holdings 1.png")


def build_pdf(doc, attachments: list[str], hidden_signers=frozenset()) -> bytes:
	"""hidden_signers: approver rows whose signature the reader may not see yet."""
	html = frappe.render_template(TEMPLATE, {
		"doc": doc,
		"plain": to_plain,
		# Currency code, not symbol: "AED 4,200.00" reads the same for everyone.
		"amount": f"{doc.currency or ''} {fmt_money(doc.amount, precision=2)}".strip() if doc.has_amount else "",
		"approvers": _approver_rows(doc, hidden_signers),
		"show_signatures": doc.signature_required or any(r.signature for r in doc.approvers),
		"attachments": attachments,
		"logs": doc.logs,
		"fmt": _fmt,
		"logo": _logo(),
		"generated_on": _fmt(now_datetime()),
		"generated_by": frappe.db.get_value("User", frappe.session.user, "full_name") or frappe.session.user,
	})
	return get_pdf(html, {"page-size": "A4", "margin-top": "12mm", "margin-bottom": "12mm",
		"margin-left": "12mm", "margin-right": "12mm"})


def _approver_rows(doc, hidden_signers) -> list[dict]:
	"""Approvers in level order; a delegate who acted is named next to the approver."""
	rows = []
	for row in sorted(doc.approvers, key=lambda r: r.level):
		acted_for = ""
		if row.action_by and row.action_by != row.approver_user:
			acted_for = frappe.db.get_value("User", row.action_by, "full_name") or row.action_by
		signature = None if row.name in hidden_signers else row.signature
		rows.append({**row.as_dict(), "acted_for": acted_for, "signature": signature})
	return rows


def _fmt(value) -> str:
	return format_datetime(value, "dd-MM-yyyy hh:mm a") if value else ""


def _logo() -> str:
	"""The logo as a data URI: wkhtmltopdf cannot always reach the site's own URL."""
	path = frappe.get_app_path("jh_digitrack", *LOGO)
	if not os.path.exists(path):
		return ""
	with open(path, "rb") as f:
		return "data:image/png;base64," + base64.b64encode(f.read()).decode()
