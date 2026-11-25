"""The logged-in employee's yearly goal plan, for the J-Reflect "Self" screens."""

import frappe
from frappe import _
from frappe.utils import flt

from jh_digitrack.api.helpers.goal_access import jh_user_of

QUARTERS = ("Q1", "Q2", "Q3", "Q4")
EDITABLE_STATUSES = ("Draft", "Rejected")
PLAN_FIELDS = (
	"name", "status", "docstatus", "employee_name", "manager_name", "total_weightage",
	"yearly_score", "employee_comment", "manager_comment",
)
GOAL_FIELDS = (
	"name", "perspective", "goal", "description", "measure", "direction", "weightage", "yearly_target",
	"q1_target", "q2_target", "q3_target", "q4_target", "actual_to_date", "achievement_pct", "weighted_score",
)


@frappe.whitelist(methods=["GET"])
def get_my_plan(year=None):
	settings = frappe.get_single("JH Goal Settings")
	year = year or settings.open_year
	plan_name = _plan_name(_me(), year)
	plan = frappe.get_doc("JH Goal Plan", plan_name) if frappe.db.exists("JH Goal Plan", plan_name) else None
	return {
		"year": year,
		"planning_open": bool(settings.plan_window_open) and str(year) == str(settings.open_year),
		"open_quarter": settings.open_quarter,
		"perspective_options": frappe.get_all(
			"JH Goal Perspective", filters={"disabled": 0}, order_by="sequence asc", pluck="name"
		),
		"plan": _plan_payload(plan) if plan else None,
		"quarters": _quarter_payload(plan) if plan else [],
	}


@frappe.whitelist(methods=["POST"])
def save_my_plan(year, perspectives, goals, employee_comment=None):
	me = _me()
	plan_name = _plan_name(me, year)
	if frappe.db.exists("JH Goal Plan", plan_name):
		doc = frappe.get_doc("JH Goal Plan", plan_name)
		if doc.docstatus != 0 or doc.status not in EDITABLE_STATUSES:
			frappe.throw(_("This plan is {0} and can no longer be changed.").format(doc.status))
	else:
		doc = frappe.new_doc("JH Goal Plan")
		doc.employee = me
		doc.year = str(year)

	doc.set("perspectives", [
		{"perspective": row.get("perspective"), "weightage": flt(row.get("weightage"))}
		for row in frappe.parse_json(perspectives) or []
	])
	doc.set("goals", [_goal_row(row) for row in frappe.parse_json(goals) or []])
	doc.employee_comment = employee_comment
	doc.save()
	return doc.name


def _goal_row(row):
	values = {field: row.get(field) for field in ("perspective", "goal", "description", "measure")}
	values["direction"] = "D" if row.get("direction") == "D" else "U"
	for field in ("weightage", "yearly_target", "q1_target", "q2_target", "q3_target", "q4_target"):
		values[field] = flt(row.get(field))
	return values


def _plan_payload(plan):
	payload = {field: plan.get(field) for field in PLAN_FIELDS}
	payload["editable"] = plan.docstatus == 0 and plan.status in EDITABLE_STATUSES
	payload["perspectives"] = [
		{"perspective": p.perspective, "weightage": p.weightage, "weighted_score": p.weighted_score}
		for p in plan.perspectives
	]
	actuals = _actuals_by_goal(plan.name)
	payload["goals"] = [
		{**{field: goal.get(field) for field in GOAL_FIELDS}, "quarter_actuals": actuals.get(goal.name, {})}
		for goal in plan.goals
	]
	return payload


def _quarter_payload(plan):
	reviews = {
		r.quarter: r
		for r in frappe.get_all(
			"JH Goal Quarterly Review",
			filters={"goal_plan": plan.name, "docstatus": ["<", 2]},
			fields=["name", "quarter", "status", "docstatus", "quarter_score"],
		)
	}
	return [
		{"quarter": q, **(reviews[q] if q in reviews else {"name": None, "status": "Not Started", "quarter_score": None})}
		for q in QUARTERS
	]


def _actuals_by_goal(plan_name):
	"""{plan goal row: {quarter: actual}} from the plan's quarterly reviews."""
	rows = frappe.db.sql(
		"""
		select item.plan_item, review.quarter, item.actual
		from `tabJH Goal Quarterly Review Item` item
		join `tabJH Goal Quarterly Review` review on review.name = item.parent
		where review.goal_plan = %s and review.docstatus < 2
		""",
		plan_name,
		as_dict=True,
	)
	actuals = {}
	for row in rows:
		actuals.setdefault(row.plan_item, {})[row.quarter] = row.actual
	return actuals


def _me():
	me = jh_user_of()
	if not me:
		frappe.throw(_("Your login is not linked to an employee record."), frappe.PermissionError)
	return me


def _plan_name(employee, year):
	return f"GP-{employee}-{year}"
