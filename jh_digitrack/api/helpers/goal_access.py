"""Who may see and act on a JH Goal Plan or JH Goal Quarterly Review.

Both DocTypes carry `employee` and `reporting_manager` (JH User Master names).
"""

import frappe
from frappe import _

GOAL_ADMIN_ROLES = {"System Manager", "JH Digitrack Admin"}


def is_goal_admin(user=None):
	user = user or frappe.session.user
	return user == "Administrator" or bool(GOAL_ADMIN_ROLES & set(frappe.get_roles(user)))


def jh_user_of(user=None):
	"""The JH User Master name (employee code) linked to a login user."""
	user = user or frappe.session.user
	return frappe.db.get_value("JH User Master", {"user": user}, "name")


def is_goal_employee(doc, user=None):
	me = jh_user_of(user)
	return bool(me) and doc.employee == me


def is_goal_manager(doc, user=None):
	me = jh_user_of(user)
	return bool(me) and doc.reporting_manager == me


def is_yearly_appraisal_employee(employee):
	"""Yearly Appraisal Employee ticked in PMS Employees: only the yearly evaluation, no goal plan or quarters."""
	return bool(frappe.db.get_value("PMS Employees", employee, "yearly_appraisal_employee"))


def check_uses_goal_plan(employee):
	if is_yearly_appraisal_employee(employee):
		frappe.throw(
			_("{0} is a yearly appraisal employee: only the Yearly Submission applies, not Yearly Goals or Q1-Q4.").format(employee),
			frappe.PermissionError,
		)


def check_can_act_as_employee(doc):
	if not (is_goal_employee(doc) or is_goal_admin()):
		frappe.throw(_("Only {0} can do this.").format(doc.employee_name or doc.employee), frappe.PermissionError)


def check_can_act_as_manager(doc):
	if not (is_goal_manager(doc) or is_goal_admin()):
		frappe.throw(_("Only the reporting manager can do this."), frappe.PermissionError)


def check_edit_lock(doc):
	"""While waiting for approval, only the manager (or an admin) may change the record."""
	before = doc.get_doc_before_save()
	waiting = before and before.status == "Pending Approval" and doc.status == "Pending Approval"
	if waiting and not (is_goal_manager(doc) or is_goal_admin()):
		frappe.throw(_("This is waiting for your manager's approval and cannot be changed."))
