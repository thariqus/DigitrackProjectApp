"""Activity timeline for a JH Goal Plan or JH Goal Quarterly Review.

Built from the Version log (both DocTypes track changes): each save is read as
drafted, saved, sent for approval, rejected or approved, with the comment made at that step.
The yearly plan's timeline also lists each quarter's status steps, without their comments.
"""

from html import unescape

import frappe
from frappe import _
from frappe.utils import get_fullname, strip_html_tags

from jh_digitrack.api.helpers.goal_access import is_goal_admin, is_goal_employee, is_goal_manager

TRACKED_FIELDS = ("status", "employee_comment", "manager_comment")
STATUS_KINDS = {"Pending Approval": "sent", "Rejected": "rejected", "Approved": "approved"}
QUARTER_KINDS = ("drafted", "sent", "rejected", "approved")


@frappe.whitelist(methods=["GET"])
def get_history(doctype, name):
	if doctype not in ("JH Goal Plan", "JH Goal Quarterly Review"):
		frappe.throw(_("Not allowed."), frappe.PermissionError)
	doc = frappe.get_doc(doctype, name)
	if not (is_goal_employee(doc) or is_goal_manager(doc) or is_goal_admin()):
		frappe.throw(_("You cannot see this history."), frappe.PermissionError)

	events = _doc_events(doc)
	if doctype == "JH Goal Plan":
		events += _quarter_events(doc.name)
	return sorted(events, key=lambda event: event["at"], reverse=True)


def _quarter_events(plan_name):
	"""Status steps of each quarter of the plan, without comments."""
	events = []
	for review_name in frappe.get_all("JH Goal Quarterly Review", filters={"goal_plan": plan_name}, pluck="name"):
		review = frappe.get_doc("JH Goal Quarterly Review", review_name)
		for event in _doc_events(review):
			if event["kind"] in QUARTER_KINDS:
				events.append({**event, "comment": None, "comment_by": None})
	return events


def _doc_events(doc):
	scope = doc.get("quarter") or "Yearly"
	events = [_event(scope, "drafted", doc.creation, doc.owner)]
	for version, before, after, changed in _state_steps(doc):
		kind = _kind(before, after)
		if not kind:
			continue
		comment, comment_by = None, None
		if kind == "sent":
			comment, comment_by = after["employee_comment"], "employee"
		elif kind in ("rejected", "approved") and "manager_comment" in changed:
			# Only a comment written at this step; an older rejection note is not repeated.
			comment, comment_by = after["manager_comment"], "manager"
		elif kind == "saved" and "employee_comment" in changed:
			comment, comment_by = after["employee_comment"], "employee"
		events.append(_event(scope, kind, version.creation, version.owner, comment, comment_by))
	return events


def _state_steps(doc):
	"""[(version, state before, state after, changed fields)] oldest first.

	Walks the versions newest to oldest from the current values, undoing each change,
	so every step knows the status and comments it had."""
	versions = frappe.get_all(
		"Version",
		filters={"ref_doctype": doc.doctype, "docname": doc.name},
		fields=["owner", "creation", "data"],
		order_by="creation desc",
	)
	state = _state_of(doc)
	steps = []
	for version in versions:
		after = dict(state)
		changed = {
			field: old
			for field, old, _new in (frappe.parse_json(version.data) or {}).get("changed", [])
			if field in TRACKED_FIELDS
		}
		state.update(changed)
		steps.append((version, dict(state), after, set(changed)))
	steps.reverse()
	return steps


def _state_of(doc):
	return {field: doc.get(field) for field in TRACKED_FIELDS}


def _kind(before, after):
	if before["status"] != after["status"]:
		return STATUS_KINDS.get(after["status"])
	# Saves after approval are roll-ups (achievement, goals added in a quarter), not user steps.
	if after["status"] in ("Draft", "Rejected"):
		return "saved"
	return None


def _event(scope, kind, at, user, comment=None, comment_by=None):
	return {
		"scope": scope,
		"kind": kind,
		"at": str(at),
		"by": get_fullname(user),
		"comment": unescape(strip_html_tags(comment)).strip() if comment else None,
		"comment_by": comment_by if comment else None,
	}
