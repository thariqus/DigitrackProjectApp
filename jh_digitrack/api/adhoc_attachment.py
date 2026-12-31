"""Attachments on ad-hoc approval requests.

Files are private File records attached to the JH Adhoc Request. Uploads and downloads go
through these methods, not Frappe's /private/files URLs: only admins have role-level read on
the request, so the access check here (requester, approvers, their delegates) is the gate.
Type and size are checked by the File before_insert hook (helpers/file_validation.py), and
permissions.adhoc_file_has_permission blocks changes through Frappe's own File API.
"""

import frappe
from frappe import _
from frappe.utils import get_datetime
from pypdf.errors import PyPdfError

from jh_digitrack.api.helpers.adhoc_access import require_digisign_access
from jh_digitrack.api.helpers.adhoc_flow import REQUEST, AdhocFlow, employee_of
from jh_digitrack.api.helpers.adhoc_signature import is_file_signed, pdf_pages, signed_rows_for
from jh_digitrack.api.helpers.file_validation import ADHOC_REQUEST_MAX_FILE_SIZE_MB, validate_adhoc_attachment
from jh_digitrack.api.helpers.pdf_view import pdf_of

MAX_FILES_PER_REQUEST = 10
FILE_FIELDS = ["name", "file_name", "file_size", "owner", "creation"]


@frappe.whitelist(methods=["POST"])
def upload_draft():
	"""Upload a file for a request that is not sent yet; attach_drafts links it when it is."""
	require_digisign_access()
	file_doc = _store_upload()
	pdf_of(file_doc)  # convert a Word, Excel or image file now, so the request opens fast
	return {"name": file_doc.name, "file_name": file_doc.file_name}


@frappe.whitelist(methods=["POST"])
def upload_attachment(name: str):
	flow = _flow(name, for_update=True)
	if not flow.can_attach():
		frappe.throw(_("You cannot add attachments to this request now."), frappe.PermissionError)
	_check_file_count(flow, adding=1)
	file_doc = _store_upload({"attached_to_doctype": REQUEST, "attached_to_name": name})
	pdf_of(file_doc)  # convert a Word, Excel or image file now, so the request opens fast
	flow.record_attachment("Attachment Added", file_doc.file_name)
	return list_attachments(flow)


@frappe.whitelist(methods=["GET"])
def view_pdf(name: str, file: str):
	"""The attachment as a PDF, for the preview and for signing: Word, Excel and image files are converted."""
	_flow(name)
	file_doc = _attached_file(name, file)
	pdf = pdf_of(file_doc)
	if not pdf:
		frappe.throw(_("{0} cannot be shown as a PDF. Download it to open it.").format(file_doc.file_name))
	frappe.response.filename = file_doc.file_name.rsplit(".", 1)[0] + ".pdf"
	frappe.response.filecontent = pdf
	frappe.response.type = "download"


def attach_drafts(flow: AdhocFlow, files: list[str]):
	"""Link my uploaded drafts to the request. Any problem stops the whole request."""
	if not files:
		return
	_check_file_count(flow, adding=len(files))
	for file in files:
		file_doc = frappe.get_doc("File", file)
		if file_doc.owner != flow.user or file_doc.attached_to_doctype or not file_doc.is_private or file_doc.is_folder:
			frappe.throw(_("You can attach only files you uploaded for this request."), frappe.PermissionError)
		validate_adhoc_attachment(file_doc, file_doc.file_name)
		file_doc.update({"attached_to_doctype": REQUEST, "attached_to_name": flow.doc.name})
		file_doc.save(ignore_permissions=True)
		flow.record_attachment("Attachment Added", file_doc.file_name)


def drop_attachments(flow: AdhocFlow, files: list[str]) -> list:
	"""Take files off a request that is being resubmitted, whoever attached them.

	Returns the File documents, unlinked but not deleted: deleting removes them from disk, which
	a rollback cannot undo, so the caller deletes them when nothing else can fail.
	"""
	dropped = [_attached_file(flow.doc.name, file) for file in dict.fromkeys(files)]
	for file_doc in dropped:
		file_doc.db_set({"attached_to_doctype": None, "attached_to_name": None})
		flow.record_attachment("Attachment Removed", file_doc.file_name)
	return dropped


@frappe.whitelist(methods=["POST"])
def remove_attachment(name: str, file: str):
	flow = _flow(name, for_update=True)
	file_doc = _attached_file(name, file)
	if file_doc.owner != frappe.session.user or not flow.can_attach():
		frappe.throw(_("Only the person who attached a file can remove it, while the request is open."), frappe.PermissionError)
	if is_file_signed(flow.doc, file):
		frappe.throw(_("{0} has been signed by an approver and cannot be removed.").format(file_doc.file_name))
	if _approved_with(flow.doc, file_doc):
		frappe.throw(_("{0} was there when an approver approved, so it cannot be removed.").format(file_doc.file_name))
	if _is_last_pdf_to_sign(flow, list_attachments(flow), file):
		frappe.throw(_("Approvers still have to sign this request, so its last document to sign cannot be removed. Attach another one first."))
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
	hidden = flow.hidden_signers()
	for f in files:
		emp = employee_of(f.owner)
		f.uploaded_by = emp.full_name if emp else f.owner
		f.is_pdf = f.file_name.lower().endswith(".pdf")
		pdf = pdf_of(frappe.get_doc("File", f.name))
		f.pages = pdf_pages(pdf) if pdf else 0  # pages it can be previewed and signed on
		signed = signed_rows_for(flow.doc, f.name)
		f.signed_by = [r.approver_name for r in signed if r.name not in hidden]
		f.can_remove = can_change and f.owner == flow.user and not signed and not _approved_with(flow.doc, f)
	for f in files:
		f.can_remove = f.can_remove and not _is_last_pdf_to_sign(flow, files, f.name)
	return files


def _store_upload(link: dict | None = None):
	"""Save the uploaded file as a private File, after the size and PDF checks."""
	upload = frappe.request.files.get("file")
	if not upload or not upload.filename:
		frappe.throw(_("Choose a file to attach."))
	content = upload.stream.read()
	# Stop large files before they are written to disk; the hook re-checks the saved size.
	if len(content) > ADHOC_REQUEST_MAX_FILE_SIZE_MB * 1024 * 1024:
		frappe.throw(_("Attachments cannot be larger than {0}MB.").format(ADHOC_REQUEST_MAX_FILE_SIZE_MB))
	if upload.filename.lower().endswith(".pdf") and not pdf_pages(content):
		frappe.throw(_("{0} is damaged or password protected. Attach a PDF that opens without a password.").format(upload.filename))
	file_doc = frappe.get_doc({
		"doctype": "File", "file_name": upload.filename, "is_private": 1, "content": content, **(link or {}),
	})
	if not link:
		validate_adhoc_attachment(file_doc, upload.filename)  # the hook knows only linked files
	try:
		return file_doc.insert(ignore_permissions=True)
	except PyPdfError:
		# Frappe parses every PDF to look for scripts; a file it cannot parse is not a real PDF.
		frappe.throw(_("{0} is damaged or is not a real PDF.").format(upload.filename))


def _check_file_count(flow: AdhocFlow, adding: int):
	current = frappe.db.count("File", {"attached_to_doctype": REQUEST, "attached_to_name": flow.doc.name})
	if current + adding > MAX_FILES_PER_REQUEST:
		frappe.throw(_("A request can have at most {0} attachments.").format(MAX_FILES_PER_REQUEST))


def _flow(name: str, for_update: bool = False) -> AdhocFlow:
	require_digisign_access()
	if not frappe.db.exists(REQUEST, name):
		frappe.throw(_("Request {0} was not found.").format(name), frappe.DoesNotExistError)
	# Locked for a change: a file must not change while someone is approving.
	flow = AdhocFlow(frappe.get_doc(REQUEST, name, for_update=for_update))
	if not flow.can_view():
		frappe.throw(_("You are not part of this request."), frappe.PermissionError)
	return flow


def _attached_file(name: str, file: str):
	file_name = frappe.db.get_value("File", {"name": file, "attached_to_doctype": REQUEST, "attached_to_name": name})
	if not file_name:
		frappe.throw(_("This file is not attached to request {0}.").format(name), frappe.DoesNotExistError)
	return frappe.get_doc("File", file_name)


def _approved_with(doc, file) -> bool:
	"""Someone approved this round after the file was added, so it is part of what they approved."""
	return any(r.status == "Approved" and get_datetime(r.action_on) >= get_datetime(file.creation) for r in doc.approvers)


def _is_last_pdf_to_sign(flow: AdhocFlow, files: list[dict], file: str) -> bool:
	"""An approver who must sign needs a document to sign; keep at least one while anyone is still to sign."""
	return flow.has_signers_left() and [f.name for f in files if f.pages] == [file]
