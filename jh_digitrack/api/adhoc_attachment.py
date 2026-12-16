"""Attachments on ad-hoc approval requests.

Files are private File records attached to the JH Adhoc Request. Uploads and downloads go
through these methods, not Frappe's /private/files URLs: only admins have role-level read on
the request, so the access check here (requester, approvers, their delegates) is the gate.
Type and size are checked by the File before_insert hook (helpers/file_validation.py).
"""

import frappe
from frappe import _
from pypdf.errors import PyPdfError

from jh_digitrack.api.helpers.adhoc_flow import REQUEST, AdhocFlow, employee_of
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
		f.can_remove = can_change and f.owner == flow.user
	return files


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
