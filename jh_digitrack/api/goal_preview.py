"""Read-only preview of an employee's yearly goal plan and its Q1-Q4 reviews, for the Yearly Submission reviewers.

The reporting manager, functional manager, skip-level manager and HR (PMS admins for their own
cost centers, super admins for everyone) can open it.
"""

import frappe
from frappe import _

from jh_digitrack.api.helpers.goal_access import is_goal_admin
from jh_digitrack.api.my_goals import QUARTERS, plan_response, quarter_response


@frappe.whitelist(methods=["GET"])
def get_goal_preview(employee_code, year):
	_check_can_preview(employee_code, year)
	plan = plan_response(employee_code, str(year))
	return {
		"employee_code": employee_code,
		"employee_name": frappe.db.get_value("PMS Employees", employee_code, "full_name"),
		"year": str(year),
		"plan": plan,
		"quarters": {quarter: quarter_response(employee_code, quarter, str(year)) for quarter in QUARTERS}
		if plan["plan"]
		else {},
	}


def _check_can_preview(employee_code, year):
	user = frappe.session.user
	if is_goal_admin(user):
		return
	reviewers = frappe.db.get_value(
		"PMS Employees",
		employee_code,
		["manager_email", "functional_manager_email", "skip_level_manager_email"],
		as_dict=True,
	)
	if reviewers and user in reviewers.values():
		return
	# The Yearly Submission list finds the reporting manager on the Goal Assessment.
	if frappe.db.exists("Goal Assessment", {"employee_code": employee_code, "year": str(year), "manager": user}):
		return
	if _is_hr_for(user, employee_code):
		return
	frappe.throw(_("You are not allowed to view the goals of {0}.").format(employee_code), frappe.PermissionError)


def _is_hr_for(user, employee_code):
	from jh_digitrack.api.hr_submission import _get_pms_user
	from jh_digitrack.api.pms_report import _get_admin_scoped_employees

	pms_user = _get_pms_user(user)
	if pms_user.super_admin:
		return True
	if not pms_user.pms_admin:
		return False
	return any(e.employee_code == employee_code for e in _get_admin_scoped_employees(pms_user.employee_code))
