"""Emails for the ad-hoc approval flow: the approver whose turn it is, and the requester at the end."""

import frappe
from frappe.utils import escape_html, fmt_money, get_url

from jh_digitrack.api.helpers.email import send_notification_email


def notify_after_change(doc, previous_level: int | None, previous_status: str | None):
	"""Send the emails a change calls for, judged from the state before and after it."""
	if doc.status == "Pending" and (doc.current_level != previous_level or previous_status != "Pending"):
		_notify_turn(doc)
	elif doc.status in ("Approved", "Rejected") and previous_status != doc.status:
		_notify_requester(doc)


def _notify_turn(doc):
	recipients = [r.approver_user for r in doc.approvers if r.status == "Pending"]
	if not recipients:
		return
	subject = f"Approval needed: {doc.subject} ({doc.name})"
	intro = f"{escape_html(doc.requester_name)} has asked for your approval (level {doc.current_level})."
	send_notification_email(doc.name, recipients, subject, _body(doc, intro))


def _notify_requester(doc):
	last = doc.logs[-1] if doc.logs else None
	who = f" by {escape_html(last.actor_name)}" if last else ""
	reason = f"<p><b>Remarks:</b> {escape_html(last.remarks)}</p>" if last and last.remarks else ""
	subject = f"Your request was {doc.status.lower()}: {doc.subject} ({doc.name})"
	intro = f"Your request was <b>{doc.status.lower()}</b>{who}.{reason}"
	send_notification_email(doc.name, doc.requester_user, subject, _body(doc, intro))


def _body(doc, intro: str) -> str:
	amount = ""
	if doc.has_amount:
		amount = f"<tr><td><b>Amount</b></td><td>{fmt_money(doc.amount, currency=doc.currency)}</td></tr>"
	link = get_url(f"/jh-digitrack/approvals?request={doc.name}")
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
