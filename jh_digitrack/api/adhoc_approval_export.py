"""Excel export of ad-hoc approvals: a summary sheet (one row per request) and a history sheet
(one row per action, every round), so the full approval trail can be filed or audited."""

import io

import frappe
from frappe.utils import format_datetime
from openpyxl import Workbook
from openpyxl.cell.cell import ILLEGAL_CHARACTERS_RE
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter

from jh_digitrack.api.helpers.adhoc_text import to_plain

HEADER_FILL = PatternFill("solid", fgColor="972E26")
HEADER_FONT = Font(bold=True, color="FFFFFF")

SUMMARY_COLUMNS = [
	("DigiTrack ID", 20), ("Subject", 36), ("Description", 50), ("Amount", 14), ("Currency", 10),
	("Requested By (Emp ID)", 18), ("Requested By", 26), ("Requested On", 20), ("Status", 12),
	("Round", 8), ("Approval Chain", 60), ("Attachments", 40),
]
HISTORY_COLUMNS = [
	("DigiTrack ID", 20), ("Subject", 36), ("Requested By (Emp ID)", 18), ("Requested By", 26),
	("Requested On", 20), ("Round", 8), ("Level", 8), ("Action", 16), ("Action By (Emp ID)", 18),
	("Action By", 26), ("On Behalf Of", 26), ("Action On", 20), ("Remarks", 50),
]


def build_workbook(docs: list) -> bytes:
	wb = Workbook()
	summary = wb.active
	summary.title = "Requests"
	_write(summary, SUMMARY_COLUMNS, [_summary_row(d) for d in docs])
	history = wb.create_sheet("Approval History")
	_write(history, HISTORY_COLUMNS, [row for d in docs for row in _history_rows(d)])
	buffer = io.BytesIO()
	wb.save(buffer)
	return buffer.getvalue()


def _summary_row(doc) -> list:
	chain = " → ".join(
		f"L{r.level}{f' {r.level_name}' if r.level_name else ''}: {r.approver_name} ({r.status}"
		+ (f" {format_datetime(r.action_on, 'dd-MM-yyyy HH:mm')}" if r.action_on else "") + ")"
		for r in sorted(doc.approvers, key=lambda r: r.level)
	)
	return [
		doc.name, to_plain(doc.subject), to_plain(doc.description), doc.amount if doc.has_amount else None,
		doc.currency if doc.has_amount else None, doc.requester, doc.requester_name,
		_dt(doc.requested_on), doc.status, doc.round, chain, _attachment_names(doc.name),
	]


def _history_rows(doc) -> list[list]:
	return [
		[
			doc.name, to_plain(doc.subject), doc.requester, doc.requester_name, _dt(doc.requested_on),
			log.round, log.level or None, log.action, log.actor_employee, log.actor_name,
			log.on_behalf_of, _dt(log.action_on), to_plain(log.remarks),
		]
		for log in doc.logs
	]


def _attachment_names(name: str) -> str:
	files = frappe.get_all(
		"File", filters={"attached_to_doctype": "JH Adhoc Request", "attached_to_name": name},
		order_by="creation asc", pluck="file_name",
	)
	return "\n".join(files)


def _write(sheet, columns, rows):
	sheet.append([title for title, _ in columns])
	for cell in sheet[1]:
		cell.fill, cell.font = HEADER_FILL, HEADER_FONT
	for i, (_, width) in enumerate(columns, start=1):
		sheet.column_dimensions[get_column_letter(i)].width = width
	for row in rows:
		# Excel refuses control characters, which pasted text can carry.
		sheet.append([ILLEGAL_CHARACTERS_RE.sub("", v) if isinstance(v, str) else v for v in row])
	for row in sheet.iter_rows(min_row=2):
		for cell in row:
			cell.alignment = Alignment(vertical="top", wrap_text=True)
			if cell.data_type == "f":
				cell.data_type = "s"  # text starting with "=" stays text, never a formula
	sheet.freeze_panes = "A2"


def _dt(value) -> str:
	return format_datetime(value, "dd-MM-yyyy HH:mm") if value else ""
