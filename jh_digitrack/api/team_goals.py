"""Reporting manager's view of the team's yearly goal plans and quarterly reviews (J-Reflect "Goal Approvals").

Approve and reject go through jh_digitrack.api.goal_plan, which checks the caller is the reporting manager.
"""

import frappe
from frappe import _
from frappe.utils import get_datetime, now_datetime

from jh_digitrack.api.helpers.goal_access import is_goal_admin, jh_user_of
from jh_digitrack.api.my_goals import QUARTERS, goal_years, pick_year, plan_response, quarter_response

PENDING = "Pending Approval"
# Per manager: when they last opened each employee's preview (a user default per employee).
SEEN_KEY = "jh_goal_seen:{0}"


@frappe.whitelist(methods=["GET"])
def get_team(year=None):
	"""Everyone who reports to the logged-in manager, with the status of their plan and each quarter."""
	members = frappe.get_all(
		"JH User Master",
		filters={"reporting_manager": _me(), "active": 1},
		fields=["name", "full_name", "designation_name"],
		order_by="full_name asc",
	)
	# Yearly appraisal employees have only the Yearly Submission, no goal plan to approve.
	yearly_only = set(
		frappe.get_all(
			"PMS Employees",
			filters={"name": ["in", [m.name for m in members] or [""]], "yearly_appraisal_employee": 1},
			pluck="name",
		)
	)
	members = [m for m in members if m.name not in yearly_only]
	employees = [m.name for m in members]
	years = goal_years(employees)
	year = pick_year(years, employees, year)
	plans = {
		p.employee: p
		for p in frappe.get_all(
			"JH Goal Plan",
			filters={"employee": ["in", employees or [""]], "year": year, "docstatus": ["<", 2]},
			fields=["name", "employee", "status", "modified", "sent_for_approval_on"],
		)
	}
	quarters = _quarter_statuses([p.name for p in plans.values()])
	rows = []
	for member in members:
		plan = plans.get(member.name)
		statuses = quarters.get(plan.name, {}) if plan else {}
		last = max([plan.modified] + [q["modified"] for q in statuses.values()]) if plan else None
		quarter_status = {q: statuses[q]["status"] if q in statuses else "Not Started" for q in QUARTERS}
		# The last time the employee sent something; newer than the manager's last look = new for the manager.
		sent = [plan.sent_for_approval_on] + [q["sent"] for q in statuses.values()] if plan else []
		last_sent = max((d for d in sent if d), default=None)
		seen = frappe.defaults.get_user_default(SEEN_KEY.format(member.name))
		rows.append({
			"employee": member.name,
			"employee_name": member.full_name,
			"designation": member.designation_name,
			"plan": plan.name if plan else None,
			"status": plan.status if plan else "Not Started",
			"quarters": quarter_status,
			"last_action": str(last) if last else None,
			"needs_review": bool(plan) and (plan.status == PENDING or PENDING in quarter_status.values()),
			"unseen": bool(last_sent) and (not seen or get_datetime(last_sent) > get_datetime(seen)),
		})
	# New to the manager first, then anything waiting for review.
	rows.sort(key=lambda row: (not row["unseen"], not row["needs_review"]))
	return {"year": year, "years": years, "members": rows}


@frappe.whitelist(methods=["GET"])
def get_member_plan(employee, year=None):
	_check_reports_to_me(employee)
	response = plan_response(employee, year)
	response["employee_name"] = frappe.db.get_value("JH User Master", employee, "full_name")
	return response


@frappe.whitelist(methods=["GET"])
def get_member_quarter(employee, quarter, year=None):
	_check_reports_to_me(employee)
	return quarter_response(employee, quarter, year)


@frappe.whitelist(methods=["POST"])
def mark_seen(employee):
	"""The manager opened this employee's preview: what was sent so far is no longer new."""
	_check_reports_to_me(employee)
	frappe.defaults.set_user_default(SEEN_KEY.format(employee), str(now_datetime()))


def _quarter_statuses(plan_names):
	"""{plan: {quarter: {status, modified, sent}}}"""
	result = {}
	if not plan_names:
		return result
	for review in frappe.get_all(
		"JH Goal Quarterly Review",
		filters={"goal_plan": ["in", plan_names], "docstatus": ["<", 2]},
		fields=["goal_plan", "quarter", "status", "modified", "sent_for_approval_on"],
	):
		result.setdefault(review.goal_plan, {})[review.quarter] = {
			"status": review.status, "modified": review.modified, "sent": review.sent_for_approval_on,
		}
	return result


def _check_reports_to_me(employee):
	if is_goal_admin():
		return
	if frappe.db.get_value("JH User Master", employee, "reporting_manager") != _me():
		frappe.throw(_("{0} does not report to you.").format(employee), frappe.PermissionError)


def _me():
	me = jh_user_of()
	if not me:
		frappe.throw(_("Your login is not linked to an employee record."), frappe.PermissionError)
	return me
