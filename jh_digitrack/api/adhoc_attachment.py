"""Attachments on ad-hoc approval requests.

Files are private File records attached to the JH Adhoc Request. Uploads and downloads go
through these methods, not Frappe's /private/files URLs: only admins have role-level read on
the request, so the access check here (requester, approvers, their delegates) is the gate.
Type and size are checked by the File before_insert hook (helpers/file_validation.py).
"""

import io

import frappe
from frappe import _
from pypdf import PdfReader
from pypdf.errors import PyPdfError

from jh_digitrack.api.helpers.adhoc_flow import REQUEST, AdhocFlow, employee_of
from jh_digitrack.api.helpers.adhoc_signature import is_file_signed, signed_rows_for
from jh_digitrack.api.helpers.file_validation import ADHOC_REQUEST_MAX_FILE_SIZE_MB

MAX_FILES_PER_REQUEST = 10
FILE_FIELDS = ["name", "file_name", "file_size", "owner", "creation"]


@frappe.whitelist(methods=["POST"])
def upload_attachment(name: str):
	flow = _flow(name)
	if not flow.can_attach():
		frappe.throw(_("You cannot add attachments to this request now."), frappe.PermissionError)
	upload = frappe.request.files.get("file")
	if not upload or not upload.filename:
		frappe.throw(_("Choose a file to attach."))
	if len(list_attachments(flow)) >= MAX_FILES_PER_REQUEST:
		frappe.throw(_("A request can have at most {0} attachments.").format(MAX_FILES_PER_REQUEST))

	content = upload.stream.read()
	# Stop large files before they are written to disk; the hook re-checks the saved size.
	if len(content) > ADHOC_REQUEST_MAX_FILE_SIZE_MB * 1024 * 1024:
		frappe.throw(_("Attachments cannot be larger than {0}MB.").format(ADHOC_REQUEST_MAX_FILE_SIZE_MB))
	file_doc = frappe.get_doc({
		"doctype": "File",
		"file_name": upload.filename,
		"attached_to_doctype": REQUEST,
		"attached_to_name": name,
		"is_private": 1,
		"content": content,
	})
	try:
		file_doc.insert(ignore_permissions=True)
	except PyPdfError:
		# Frappe parses every PDF to look for scripts; a file it cannot parse is not a real PDF.
		frappe.throw(_("{0} is damaged or is not a real PDF.").format(upload.filename))
	flow.record_attachment("Attachment Added", file_doc.file_name)
	return list_attachments(flow)


@frappe.whitelist(methods=["POST"])
def remove_attachment(name: str, file: str):
	flow = _flow(name)
	file_doc = _attached_file(name, file)
	if file_doc.owner != frappe.session.user or not flow.can_attach():
		frappe.throw(_("Only the person who attached a file can remove it, while the request is open."), frappe.PermissionError)
	if is_file_signed(flow.doc, file):
		frappe.throw(_("{0} has been signed by an approver and cannot be removed.").format(file_doc.file_name))
	if _is_last_file_to_sign(flow.doc):
		frappe.throw(_("Approvers still have to sign this request, so its last file cannot be removed. Attach another file first."))
	file_name = file_doc.file_name
	file_doc.delete(ignore_permissions=True)
	flow.record_attachment("Attachment Removed", file_name)
	return list_attachments(flow)


@frappe.whitelist(methods=["GET"])
def download_attachment(name: str, file: str):
	_flow(name)
	file_doc = _attached_file(name, file)
	frappe.response.filename = file_doc.file_name
	frappe.response.filecontent = file_doc.get_content()
	frappe.response.type = "download"


def list_attachments(flow: AdhocFlow) -> list[dict]:
	"""Files on the request, oldest first, with who added them and whether I may remove them."""
	files = frappe.get_all(
		"File",
		filters={"attached_to_doctype": REQUEST, "attached_to_name": flow.doc.name},
		fields=FILE_FIELDS,
		order_by="creation asc",
	)
	can_change = flow.can_attach()
	for f in files:
		emp = employee_of(f.owner)
		f.uploaded_by = emp.full_name if emp else f.owner
		f.is_pdf = f.file_name.lower().endswith(".pdf")
		f.pages = _page_count(f.name) if f.is_pdf else 0
		f.signed_by = [r.approver_name for r in signed_rows_for(flow.doc, f.name)]
		f.can_remove = can_change and f.owner == flow.user and not f.signed_by
	return files


def _page_count(file: str) -> int:
	"""Pages in a PDF, so the signing screen can place default signatures without opening each file."""
	try:
		return len(PdfReader(io.BytesIO(frappe.get_doc("File", file).get_content())).pages)
	except PyPdfError:
		return 0


def _flow(name: str) -> AdhocFlow:
	if frappe.session.user == "Guest":
		frappe.throw(_("Please log in."), frappe.PermissionError)
	if not frappe.db.exists(REQUEST, name):
		frappe.throw(_("Request {0} was not found.").format(name), frappe.DoesNotExistError)
	flow = AdhocFlow(frappe.get_doc(REQUEST, name))
	if not flow.can_view():
		frappe.throw(_("You are not part of this request."), frappe.PermissionError)
	return flow


def _attached_file(name: str, file: str):
	file_name = frappe.db.get_value("File", {"name": file, "attached_to_doctype": REQUEST, "attached_to_name": name})
	if not file_name:
		frappe.throw(_("This file is not attached to request {0}.").format(name), frappe.DoesNotExistError)
	return frappe.get_doc("File", file_name)


def _is_last_file_to_sign(doc) -> bool:
	"""An approver who must sign needs a file to review; keep at least one while anyone is still to sign."""
	to_sign = any(r.sign_required and r.status in ("Waiting", "Pending") for r in doc.approvers)
	files = frappe.db.count("File", {"attached_to_doctype": doc.doctype, "attached_to_name": doc.name})
	return to_sign and files <= 1
