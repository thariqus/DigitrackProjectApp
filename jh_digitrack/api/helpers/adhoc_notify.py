"""Emails for the ad-hoc approval flow.

- Approver: when the request reaches their level ("Approval needed"); everyone in it at once.
- Delegate of such an approver: the same, naming who they act for.
- Approver who was asked: when the request is cancelled, they are removed, or someone else hands
  their step over.
- Requester: when a step is reassigned, when a whole level has approved ("approved by X and Y, now with Z"), and at the end
  (approved or rejected).
- Every approver: when the whole request is approved, if the requester ticked it.
Each change is judged from a snapshot taken before it, so an action sends only what it caused.
"""

from dataclasses import dataclass

import frappe
from frappe.utils import escape_html, fmt_money, get_url

from jh_digitrack.api.helpers.adhoc_access import login_problem
from jh_digitrack.api.helpers.adhoc_levels import by_level, level_label
from jh_digitrack.api.helpers.adhoc_text import to_plain
from jh_digitrack.api.helpers.delegation import active_delegates
from jh_digitrack.api.helpers.email import send_notification_email


@dataclass(frozen=True)
class Snapshot:
	status: str | None
	pending: frozenset
	approved: int
	level: int
	logs: int


def snapshot(doc) -> Snapshot:
	return Snapshot(
		status=doc.status,
		pending=frozenset(r.approver_user for r in doc.approvers if r.status == "Pending"),
		approved=sum(r.status == "Approved" for r in doc.approvers),
		level=doc.current_level or 0,
		logs=len(doc.logs),
	)


def notify_after_change(doc, before: Snapshot | None):
	"""Send the emails a change calls for.

	Compares who is pending, not the level number: removing the approver whose turn it
	is moves the next person onto the same level, and they still need the email.
	"""
	before = before or Snapshot(None, frozenset(), 0, 0, 0)
	after = snapshot(doc)
	if doc.status in ("Approved", "Rejected") and before.status != doc.status:
		_notify_requester_closed(doc)
		if doc.status == "Approved" and doc.notify_approvers:
			_notify_approvers_done(doc)
		return
	if doc.status == "Cancelled" and before.status != "Cancelled":
		_notify_not_needed(doc, before.pending, "Cancelled", "cancelled this request. You no longer need to act on it", link=True)
		return
	if doc.status != "Pending":
		return
	_notify_replaced(doc, before)
	if after.approved > before.approved and after.level != before.level and before.status == "Pending":
		_notify_requester_progress(doc, before.level)
	if after.pending != before.pending or before.status != "Pending":
		_notify_turn(doc, after.pending - before.pending if before.status == "Pending" else after.pending)


def _notify_turn(doc, recipients):
	if not recipients:
		return
	subject = f"Approval needed: {to_plain(doc.subject)} ({doc.name})"
	intro = f"{escape_html(doc.requester_name)} has asked for your approval{_turn_note(doc)}."
	send_notification_email(doc.name, list(recipients), subject, _body(doc, intro))
	for delegate, names in _delegates_of(doc, recipients).items():
		who = escape_html(" and ".join(names))
		intro = f"{escape_html(doc.requester_name)} has asked for the approval of <b>{who}</b>{_turn_note(doc)}. You can act for them."
		send_notification_email(doc.name, [delegate], subject, _body(doc, intro))


def _delegates_of(doc, approvers) -> dict[str, list[str]]:
	"""Delegates who can act for these approvers and were not asked themselves, with whom they act for."""
	names = {r.approver_user: r.approver_name for r in doc.approvers}
	out: dict[str, list[str]] = {}
	for user in sorted(approvers):
		for delegate in active_delegates(user, doc):
			# The requester cannot act for others on their own request, and without access they could not open it.
			if delegate not in approvers and delegate != doc.requester_user and not login_problem(delegate):
				out.setdefault(delegate, []).append(names.get(user, user))
	return out


def _notify_replaced(doc, before: Snapshot):
	"""Tell people who were asked and are no longer on the request; and the requester about a reassigned step."""
	new = doc.logs[before.logs:]
	reassigned = next((log for log in new if log.action == "Reassigned"), None)
	gone = before.pending - {r.approver_user for r in doc.approvers}
	if reassigned:
		_notify_not_needed(doc, gone, "Reassigned", f"reassigned your step: {_plain_html(reassigned.remarks)}. You no longer need to act on it")
		if doc.requester_user != frappe.session.user:
			intro = f"{escape_html(reassigned.actor_name)} reassigned an approval step on your request: {_plain_html(reassigned.remarks)}."
			send_notification_email(doc.name, doc.requester_user, f"Reassigned: {to_plain(doc.subject)} ({doc.name})", _body(doc, intro))
	elif any(log.action == "Approver Removed" for log in new):
		_notify_not_needed(doc, gone, "No longer needed", "removed you as an approver. You no longer need to act on this request")


def _notify_not_needed(doc, users, title: str, what: str, link: bool = False):
	"""link: only while they can still open the request."""
	recipients = sorted(set(users) - {frappe.session.user})
	if recipients:
		intro = f"{_plain_html(doc.logs[-1].actor_name)} {what}."
		send_notification_email(doc.name, recipients, f"{title}: {to_plain(doc.subject)} ({doc.name})", _body(doc, intro, link))


def _plain_html(text) -> str:
	return escape_html(to_plain(text))


def _notify_requester_progress(doc, level: int):
	done = [r for r in doc.approvers if r.level == level and r.status == "Approved"]
	label = level_label(done[0])
	who = ", ".join(escape_html(r.approver_name) for r in done)
	remarks = "".join(
		f"<p><b>{escape_html(r.approver_name)}:</b> {_plain_html(r.remarks)}</p>" for r in done if r.remarks)
	names = ", ".join(escape_html(r.approver_name) for r in doc.approvers if r.status == "Pending")
	now_with = f" It is now with <b>{names}</b>{_turn_note(doc)}."
	subject = f"{label} approved: {to_plain(doc.subject)} ({doc.name})"
	intro = f"{escape_html(label)} approved your request: {who}.{now_with}{remarks}"
	send_notification_email(doc.name, doc.requester_user, subject, _body(doc, intro))


def _notify_requester_closed(doc):
	last = doc.logs[-1] if doc.logs else None
	who = f" by {escape_html(last.actor_name)}" if last else ""
	reason = f"<p><b>Remarks:</b> {_plain_html(last.remarks)}</p>" if last and last.remarks else ""
	subject = f"Your request was {doc.status.lower()}: {to_plain(doc.subject)} ({doc.name})"
	intro = f"Your request was <b>{doc.status.lower()}</b>{who}.{reason}"
	send_notification_email(doc.name, doc.requester_user, subject, _body(doc, intro))


def _notify_approvers_done(doc):
	# The requester has their own email, and without access the link would not open.
	recipients = sorted(
		user for user in {r.approver_user for r in doc.approvers} - {doc.requester_user} if not login_problem(user))
	if recipients:
		subject = f"Fully approved: {to_plain(doc.subject)} ({doc.name})"
		intro = f"All approvers have approved this request from {escape_html(doc.requester_name)}. No further action is needed."
		send_notification_email(doc.name, recipients, subject, _body(doc, intro))


def _turn_note(doc) -> str:
	row = next(r for r in doc.approvers if r.level == doc.current_level)
	name = f", {escape_html(row.level_name)}" if row.level_name else ""
	return f" (level {row.level} of {len(by_level(doc.approvers))}{name})"


def _body(doc, intro: str, link: bool = True) -> str:
	amount = ""
	if doc.has_amount:
		amount = f"<tr><td><b>Amount</b></td><td>{doc.currency or ''} {fmt_money(doc.amount, precision=2)}</td></tr>"
	url = get_url(f"/jh-digitrack/digisign?request={doc.name}")
	open_it = f'<p><a href="{url}">Open the request in DigiTrack</a></p>' if link else ""
	return f"""
		<p>{intro}</p>
		<table cellpadding="4">
			<tr><td><b>Request</b></td><td>{doc.name}</td></tr>
			<tr><td><b>Subject</b></td><td>{_plain_html(doc.subject)}</td></tr>
			{amount}
			<tr><td><b>Requested by</b></td><td>{escape_html(doc.requester_name)} ({doc.requester})</td></tr>
		</table>
		{open_it}
	"""
