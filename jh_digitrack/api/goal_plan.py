"""Approval actions for JH Goal Plan (yearly) and JH Goal Quarterly Review (quarterly).

Employee: send for approval. Reporting manager: approve or reject.
Approval submits the document, which locks it.
"""

import frappe
from frappe import _
from frappe.utils import now_datetime

from jh_digitrack.api.helpers.goal_access import check_can_act_as_employee, check_can_act_as_manager

GOAL_DOCTYPES = ("JH Goal Plan", "JH Goal Quarterly Review")


@frappe.whitelist(methods=["POST"])
def send_for_approval(doctype, name):
	doc = _get_open_doc(doctype, name)
	check_can_act_as_employee(doc)
	if doc.status not in ("Draft", "Rejected"):
		frappe.throw(_("Only a draft or rejected record can be sent for approval."))
	doc.validate_for_approval()
	doc.status = "Pending Approval"
	doc.sent_for_approval_on = now_datetime()
	doc.save(ignore_permissions=True)
	# Testing only: with "goal_auto_approve": 1 in site_config.json, sending approves straight away.
	if frappe.conf.get("goal_auto_approve"):
		_submit_as_approved(doc, comment="Auto-approved (testing)")
	return doc.status


@frappe.whitelist(methods=["POST"])
def approve(doctype, name, comment=None):
	doc = _get_open_doc(doctype, name)
	check_can_act_as_manager(doc)
	_check_pending(doc)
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


def _submit_as_approved(doc, comment=None):
	if comment:
		doc.manager_comment = comment
	doc.approved_by = frappe.session.user
	doc.approved_on = now_datetime()
	doc.flags.ignore_permissions = True
	doc.submit()


def _check_pending(doc):
	if doc.status != "Pending Approval":
		frappe.throw(_("{0} is not waiting for approval.").format(doc.name))
