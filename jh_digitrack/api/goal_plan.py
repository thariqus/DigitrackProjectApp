"""Approval actions for JH Goal Plan (yearly) and JH Goal Quarterly Review (quarterly).

Employee: send for approval. Reporting manager: approve or reject.
Approval submits the document, which locks it.
"""

import frappe
from frappe import _
from frappe.utils import now_datetime

from jh_digitrack.api.helpers.goal_access import check_can_act_as_employee, check_uses_goal_plan, check_can_act_as_manager, is_goal_admin
from jh_digitrack.api.helpers.goal_settings import check_plan_can_change

GOAL_DOCTYPES = ("JH Goal Plan", "JH Goal Quarterly Review")


@frappe.whitelist(methods=["POST"])
def send_for_approval(doctype, name):
	doc = _get_open_doc(doctype, name)
	check_can_act_as_employee(doc)
	check_uses_goal_plan(doc.employee)
	if doc.status not in ("Draft", "Rejected"):
		frappe.throw(_("Only a draft or rejected record can be sent for approval."))
	if doctype == "JH Goal Plan":
		check_plan_can_change(doc)
	doc.validate_for_approval()
	doc.status = "Pending Approval"
	doc.sent_for_approval_on = now_datetime()
	doc.save(ignore_permissions=True)
	return doc.status


@frappe.whitelist(methods=["POST"])
def approve(doctype, name, comment=None, text_ratings=None):
	doc = _get_open_doc(doctype, name)
	check_can_act_as_manager(doc)
	_check_pending(doc)
	if doctype == "JH Goal Quarterly Review":
		doc.flags.text_ratings = _read_text_ratings(doc, text_ratings)
	_submit_as_approved(doc, comment)
	return doc.status


@frappe.whitelist(methods=["POST"])
def return_for_changes(doctype, name, comment):
	doc = _get_open_doc(doctype, name)
	check_can_act_as_manager(doc)
	_check_pending(doc)
	if not (comment or "").strip():
		frappe.throw(_("Give a reason for rejecting."))
	doc.status = "Rejected"
	doc.manager_comment = comment
	doc.returned_on = now_datetime()
	doc.save(ignore_permissions=True)
	return doc.status


@frappe.whitelist(methods=["POST"])
def revise_weightage(name, weightage, reason):
	"""Admin only: change the locked weightage of an approved plan, e.g. after a role change."""
	if not is_goal_admin():
		frappe.throw(_("Only an admin can change an approved plan's weightage."), frappe.PermissionError)
	if not (reason or "").strip():
		frappe.throw(_("Give a reason for the change."))
	plan = frappe.get_doc("JH Goal Plan", name)
	plan.revise_weightage(frappe.parse_json(weightage) or {}, reason.strip())
	return plan.total_weightage


@frappe.whitelist(methods=["POST"])
def create_quarterly_review(goal_plan, quarter):
	plan = frappe.get_doc("JH Goal Plan", goal_plan)
	check_can_act_as_employee(plan)
	review = frappe.get_doc({"doctype": "JH Goal Quarterly Review", "goal_plan": plan.name, "quarter": quarter})
	review.insert(ignore_permissions=True)
	return review.name


def _get_open_doc(doctype, name):
	if doctype not in GOAL_DOCTYPES:
		frappe.throw(_("Not allowed."), frappe.PermissionError)
	doc = frappe.get_doc(doctype, name)
	if doc.docstatus != 0:
		frappe.throw(_("{0} is already approved.").format(name))
	return doc


def _read_text_ratings(doc, text_ratings):
	"""{item row: percentage}. Every Text goal in the quarter needs one."""
	given = frappe.parse_json(text_ratings) or {}
	ratings = {}
	for item in doc.items:
		if item.uom != "Text":
			continue
		try:
			rating = float(given.get(item.name))
		except (TypeError, ValueError):
			frappe.throw(_("Rate the Text goal {0} before approving.").format(frappe.bold(item.goal)))
		# Also refuses NaN.
		if not 0 <= rating <= 100:
			frappe.throw(_("The rating of {0} must be between 0 and 100.").format(frappe.bold(item.goal)))
		ratings[item.name] = rating
	return ratings


def _submit_as_approved(doc, comment=None):
	# The approval comment replaces the rejection reason of an earlier round
	# (the Audit panel keeps that one), so an old reason never shows as the approval comment.
	doc.manager_comment = (comment or "").strip()
	doc.approved_by = frappe.session.user
	doc.approved_on = now_datetime()
	doc.flags.ignore_permissions = True
	doc.submit()


def _check_pending(doc):
	if doc.status != "Pending Approval":
		frappe.throw(_("{0} is not waiting for approval.").format(doc.name))
