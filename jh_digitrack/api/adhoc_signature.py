"""Signatures for ad-hoc approvals: my saved signature, and signed copies of attached PDFs."""

import hashlib

import frappe
from frappe import _
from frappe.utils import format_datetime, now_datetime

from jh_digitrack.api.adhoc_attachment import _attached_file, _flow
from jh_digitrack.api.helpers.adhoc_flow import employee_of
from jh_digitrack.api.helpers.adhoc_signature import USER_SIGNATURE, clean_signature, saved_signature, signed_rows_for
from jh_digitrack.api.helpers.pdf_stamp import SignedCopy

SIGNATURE_PAGE = "jh_digitrack/templates/adhoc_signature_page.html"


@frappe.whitelist(methods=["GET"])
def get_my_signature():
	_require_login()
	return {"signature": saved_signature(frappe.session.user)}


@frappe.whitelist(methods=["POST"])
def save_my_signature(signature: str):
	"""Save (or replace) my signature. Past approvals keep the image they were signed with."""
	_require_login()
	image = clean_signature(signature)
	user = frappe.session.user
	doc = frappe.get_doc(USER_SIGNATURE, user) if frappe.db.exists(USER_SIGNATURE, user) else frappe.new_doc(USER_SIGNATURE)
	emp = employee_of(user)
	doc.update({"user": user, "employee": emp.name if emp else None, "signature": image})
	doc.save(ignore_permissions=True)
	return {"signature": image}


@frappe.whitelist(methods=["GET"])
def download_signed_copy(name: str, file: str):
	"""The attached PDF with every signature placed on it, and a signature page at the end."""
	flow = _flow(name)
	file_doc = _attached_file(name, file)
	if not file_doc.file_name.lower().endswith(".pdf"):
		frappe.throw(_("Only PDF files have a signed copy."))
	rows = signed_rows_for(flow.doc, file)
	if not rows:
		frappe.throw(_("No one has signed {0} yet.").format(file_doc.file_name))
	original = file_doc.get_content()
	page = _signature_page(flow.doc, file_doc.file_name, hashlib.sha256(original).hexdigest(), rows)
	base = file_doc.file_name.rsplit(".", 1)[0]
	frappe.response.filename = f"{base} - signed.pdf"
	frappe.response.filecontent = SignedCopy(original, file, rows).build(page)
	frappe.response.type = "download"


def _signature_page(doc, file_name: str, sha256: str, rows: list) -> bytes:
	from frappe.utils.pdf import get_pdf

	html = frappe.render_template(SIGNATURE_PAGE, {
		"doc": doc,
		"file_name": file_name,
		"sha256": sha256,
		"rows": [_row_view(r) for r in rows],
		"generated_on": format_datetime(now_datetime(), "dd-MM-yyyy hh:mm a"),
	})
	return get_pdf(html, {"page-size": "A4", "margin-top": "12mm", "margin-bottom": "12mm",
		"margin-left": "12mm", "margin-right": "12mm"})


def _row_view(row) -> dict:
	acted_for = ""
	if row.action_by and row.action_by != row.approver_user:
		acted_for = frappe.db.get_value("User", row.action_by, "full_name") or row.action_by
	return {**row.as_dict(), "acted_for": acted_for,
		"signed_label": format_datetime(row.signed_on, "dd-MM-yyyy hh:mm a")}


def _require_login():
	if frappe.session.user == "Guest":
		frappe.throw(_("Please log in."), frappe.PermissionError)
