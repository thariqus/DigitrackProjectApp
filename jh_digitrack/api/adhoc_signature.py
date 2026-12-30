"""Signatures for ad-hoc approvals: my saved signature, and signed copies of attached PDFs."""

import json

import frappe
from frappe import _
from frappe.utils import format_datetime, now_datetime

from jh_digitrack.api.adhoc_attachment import _attached_file, _flow
from jh_digitrack.api.helpers.adhoc_access import require_digisign_access
from jh_digitrack.api.helpers.adhoc_flow import employee_of
from jh_digitrack.api.helpers.adhoc_signature import USER_SIGNATURE, clean_signature, saved_signature, signed_rows_for
from jh_digitrack.api.helpers.pdf_stamp import SignedCopy
from jh_digitrack.api.helpers.pdf_view import pdf_of

SIGNED_FORMAT = "dd MMM yyyy, hh:mm a"
SIGNATURE_PAGE = "jh_digitrack/templates/adhoc_signature_page.html"


@frappe.whitelist(methods=["GET"])
def get_my_signature():
	require_digisign_access()
	return {"signature": saved_signature(frappe.session.user)}


@frappe.whitelist(methods=["POST"])
def save_my_signature(signature: str):
	"""Save (or replace) my signature. Past approvals keep the image they were signed with."""
	require_digisign_access()
	image = clean_signature(signature)
	user = frappe.session.user
	doc = frappe.get_doc(USER_SIGNATURE, user) if frappe.db.exists(USER_SIGNATURE, user) else frappe.new_doc(USER_SIGNATURE)
	emp = employee_of(user)
	doc.update({"user": user, "employee": emp.name if emp else None, "signature": image})
	doc.save(ignore_permissions=True)
	return {"signature": image}


@frappe.whitelist(methods=["GET"])
def download_signed_copy(name: str, file: str):
	"""The attached file as a PDF with every signature and comment placed on it, and a signature page at the end."""
	flow = _flow(name)
	file_doc = _attached_file(name, file)
	hidden = flow.hidden_signers()
	rows = [r for r in signed_rows_for(flow.doc, file) if r.name not in hidden]
	if not rows:
		frappe.throw(_("No one has signed {0} yet.").format(file_doc.file_name))
	original = pdf_of(file_doc)  # Word, Excel and image files are signed as PDF pages
	if not original:
		frappe.throw(_("{0} cannot be shown as a PDF, so it has no signed copy.").format(file_doc.file_name))
	page = _signature_page(flow.doc, file_doc, rows)
	base = file_doc.file_name.rsplit(".", 1)[0]
	frappe.response.filename = f"{base} - signed.pdf"
	frappe.response.filecontent = SignedCopy(original, file, rows, {r.name: _caption(r) for r in rows}).build(page)
	frappe.response.type = "download"


def _signature_page(doc, file_doc, rows: list) -> bytes:
	from frappe.utils.pdf import get_pdf

	html = frappe.render_template(SIGNATURE_PAGE, {
		"doc": doc,
		"file_name": file_doc.file_name,
		"rows": [_row_view(r, file_doc.name) for r in rows],
		"generated_on": format_datetime(now_datetime(), "dd-MM-yyyy hh:mm a"),
	})
	return get_pdf(html, {"page-size": "A4", "margin-top": "12mm", "margin-bottom": "12mm",
		"margin-left": "12mm", "margin-right": "12mm"})


def _row_view(row, file: str) -> dict:
	comments = [c for c in json.loads(row.signature_comments or "[]") if c["file"] == file]
	return {**row.as_dict(), "acted_for": _signed_by_delegate(row), "comments": comments,
		"signed_label": format_datetime(row.signed_on, SIGNED_FORMAT)}


def _caption(row) -> list[str]:
	"""The small lines under a signature: who signed and when."""
	delegate = _signed_by_delegate(row)
	return [
		row.approver_name + (f" (by {delegate})" if delegate else ""),
		f"Emp ID: {row.approver}",
		format_datetime(row.signed_on, SIGNED_FORMAT),
	]


def _signed_by_delegate(row) -> str:
	if not row.action_by or row.action_by == row.approver_user:
		return ""
	return frappe.db.get_value("User", row.action_by, "full_name") or row.action_by
