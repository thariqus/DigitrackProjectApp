"""Emails for the ad-hoc approval flow.

- Approver: when the request reaches their level ("Approval needed"); everyone in it at once.
- Requester: when a whole level has approved ("approved by X and Y, now with Z"), and at the end
  (approved or rejected).
Each change is judged from a snapshot taken before it, so an action sends only what it caused.
"""

from dataclasses import dataclass

from frappe.utils import escape_html, fmt_money, get_url

from jh_digitrack.api.helpers.adhoc_levels import by_level, level_label
from jh_digitrack.api.helpers.email import send_notification_email


@dataclass(frozen=True)
class Snapshot:
	status: str | None
	pending: frozenset
	approved: int
	level: int


def snapshot(doc) -> Snapshot:
	return Snapshot(
		status=doc.status,
		pending=frozenset(r.approver_user for r in doc.approvers if r.status == "Pending"),
		approved=sum(r.status == "Approved" for r in doc.approvers),
		level=doc.current_level or 0,
	)


def notify_after_change(doc, before: Snapshot | None):
	"""Send the emails a change calls for.

	Compares who is pending, not the level number: removing the approver whose turn it
	is moves the next person onto the same level, and they still need the email.
	"""
	before = before or Snapshot(None, frozenset(), 0, 0)
	after = snapshot(doc)
	if doc.status in ("Approved", "Rejected") and before.status != doc.status:
		_notify_requester_closed(doc)
		return
	if doc.status != "Pending":
		return
	if after.approved > before.approved and after.level != before.level and before.status == "Pending":
		_notify_requester_progress(doc, before.level)
	if after.pending != before.pending or before.status != "Pending":
		_notify_turn(doc, after.pending - before.pending if before.status == "Pending" else after.pending)


def _notify_turn(doc, recipients):
	if not recipients:
		return
	subject = f"Approval needed: {doc.subject} ({doc.name})"
	intro = f"{escape_html(doc.requester_name)} has asked for your approval{_turn_note(doc)}."
	send_notification_email(doc.name, list(recipients), subject, _body(doc, intro))


def _notify_requester_progress(doc, level: int):
	done = [r for r in doc.approvers if r.level == level and r.status == "Approved"]
	label = level_label(done[0])
	who = ", ".join(escape_html(r.approver_name) for r in done)
	remarks = "".join(
		f"<p><b>{escape_html(r.approver_name)}:</b> {escape_html(r.remarks)}</p>" for r in done if r.remarks)
	names = ", ".join(escape_html(r.approver_name) for r in doc.approvers if r.status == "Pending")
	now_with = f" It is now with <b>{names}</b>{_turn_note(doc)}."
	subject = f"{label} approved: {doc.subject} ({doc.name})"
	intro = f"{escape_html(label)} approved your request: {who}.{now_with}{remarks}"
	send_notification_email(doc.name, doc.requester_user, subject, _body(doc, intro))


def _notify_requester_closed(doc):
	last = doc.logs[-1] if doc.logs else None
	who = f" by {escape_html(last.actor_name)}" if last else ""
	reason = f"<p><b>Remarks:</b> {escape_html(last.remarks)}</p>" if last and last.remarks else ""
	subject = f"Your request was {doc.status.lower()}: {doc.subject} ({doc.name})"
	intro = f"Your request was <b>{doc.status.lower()}</b>{who}.{reason}"
	send_notification_email(doc.name, doc.requester_user, subject, _body(doc, intro))


def _turn_note(doc) -> str:
	row = next(r for r in doc.approvers if r.level == doc.current_level)
	name = f", {escape_html(row.level_name)}" if row.level_name else ""
	return f" (level {row.level} of {len(by_level(doc.approvers))}{name})"


def _body(doc, intro: str) -> str:
	amount = ""
	if doc.has_amount:
		amount = f"<tr><td><b>Amount</b></td><td>{doc.currency or ''} {fmt_money(doc.amount, precision=2)}</td></tr>"
	link = get_url(f"/jh-digitrack/dynamic-workflow?request={doc.name}")
	return f"""
		<p>{intro}</p>
		<table cellpadding="4">
			<tr><td><b>Request</b></td><td>{doc.name}</td></tr>
			<tr><td><b>Subject</b></td><td>{escape_html(doc.subject)}</td></tr>
			{amount}
			<tr><td><b>Requested by</b></td><td>{escape_html(doc.requester_name)} ({doc.requester})</td></tr>
		</table>
		<p><a href="{link}">Open the request in DigiTrack</a></p>
	"""
