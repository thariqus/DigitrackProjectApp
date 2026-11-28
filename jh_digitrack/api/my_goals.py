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
QUARTER_ITEM_FIELDS = (
	"plan_item", "perspective", "goal", "description", "measure", "direction", "weightage",
	"yearly_target", "target", "actual", "achievement_pct", "weighted_score",
)
GOAL_FIELDS = (
	"name", "perspective", "goal", "description", "measure", "direction", "weightage", "added_in", "yearly_target",
	"q1_target", "q2_target", "q3_target", "q4_target", "actual_to_date", "achievement_pct", "weighted_score",
)


@frappe.whitelist(methods=["GET"])
def get_my_plan(year=None):
	settings = frappe.get_single("JH Goal Settings")
	year = year or settings.open_year
	me = _me()
	plan_name = _plan_name(me, year)
	plan = frappe.get_doc("JH Goal Plan", plan_name) if frappe.db.exists("JH Goal Plan", plan_name) else None
	# Years the employee can switch between: their plans plus the open year.
	years = set(frappe.get_all("JH Goal Plan", filters={"employee": me}, pluck="year")) | {settings.open_year}
	return {
		"year": year,
		"years": sorted((y for y in years if y), reverse=True),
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


@frappe.whitelist(methods=["GET"])
def get_my_quarter(quarter, year=None):
	"""The employee's review for one quarter; before it is first saved, the goals come from the yearly plan."""
	quarter = _check_quarter(quarter)
	settings = frappe.get_single("JH Goal Settings")
	year = year or settings.open_year
	plan_name = _plan_name(_me(), year)
	plan = frappe.get_doc("JH Goal Plan", plan_name) if frappe.db.exists("JH Goal Plan", plan_name) else None
	response = {"year": year, "quarter": quarter, "is_open": settings.open_quarter == quarter, "plan_approved": False}
	if not plan:
		return response
	response["manager_name"] = plan.manager_name
	response["perspectives"] = [{"perspective": p.perspective, "weightage": p.weightage} for p in plan.perspectives]
	if plan.docstatus != 1:
		# Before the plan is approved the quarter shows the planned goals, read-only.
		return {**response, "status": "Not Started", "editable": False, "items": _planned_items(plan, quarter)}

	review_name = frappe.db.get_value(
		"JH Goal Quarterly Review", {"goal_plan": plan.name, "quarter": quarter, "docstatus": ["<", 2]}, "name"
	)
	review = frappe.get_doc("JH Goal Quarterly Review", review_name) if review_name else None
	added_in = {g.name: g.added_in for g in plan.goals if g.added_in}
	items = (
		[{field: item.get(field) for field in QUARTER_ITEM_FIELDS} for item in review.items]
		if review
		else _planned_items(plan, quarter)
	)
	for item in items:
		# The quarter a goal was first added in (unset for goals from the approved plan).
		item["added_in"] = added_in.get(item["plan_item"]) or (None if item["plan_item"] else quarter)
	status = review.status if review else "Not Started"
	return {
		**response,
		"plan_approved": True,
		"name": review.name if review else None,
		"status": status,
		"editable": status in EDITABLE_STATUSES + ("Not Started",) and (bool(review) or response["is_open"]),
		"items": items,
		"quarter_score": review.quarter_score if review else None,
		"employee_comment": review.employee_comment if review else "",
		"manager_comment": review.manager_comment if review else "",
	}


@frappe.whitelist(methods=["POST"])
def save_my_quarter(quarter, items, employee_comment=None, year=None):
	quarter = _check_quarter(quarter)
	year = year or frappe.db.get_single_value("JH Goal Settings", "open_year")
	plan_name = _plan_name(_me(), year)
	review_name = frappe.db.get_value(
		"JH Goal Quarterly Review", {"goal_plan": plan_name, "quarter": quarter, "docstatus": ["<", 2]}, "name"
	)
	if review_name:
		doc = frappe.get_doc("JH Goal Quarterly Review", review_name)
		if doc.docstatus != 0 or doc.status not in EDITABLE_STATUSES:
			frappe.throw(_("This quarter is {0} and can no longer be changed.").format(doc.status))
	else:
		doc = frappe.new_doc("JH Goal Quarterly Review")
		doc.goal_plan = plan_name
		doc.quarter = quarter
	doc.set("items", [_quarter_item_row(row) for row in frappe.parse_json(items) or []])
	doc.employee_comment = employee_comment
	doc.save()
	return doc.name


def _planned_items(plan, quarter):
	"""The quarter's goals as the yearly plan has them, before a review is saved."""
	target_field = f"{quarter.lower()}_target"
	return [
		{"plan_item": g.name, "perspective": g.perspective, "goal": g.goal, "description": g.description,
		 "measure": g.measure, "direction": g.direction, "weightage": g.weightage,
		 "yearly_target": g.yearly_target, "target": g.get(target_field), "actual": 0}
		for g in plan.goals
	]


def _quarter_item_row(row):
	values = {field: row.get(field) for field in ("plan_item", "perspective", "goal", "description", "measure")}
	values["direction"] = "D" if row.get("direction") == "D" else "U"
	for field in ("weightage", "target", "actual"):
		values[field] = flt(row.get(field))
	return values


def _check_quarter(quarter):
	quarter = (quarter or "").upper()
	if quarter not in QUARTERS:
		frappe.throw(_("Unknown quarter {0}.").format(quarter))
	return quarter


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
	result = []
	for q in QUARTERS:
		review = reviews.get(q) or {"name": None, "status": "Not Started", "docstatus": 0, "quarter_score": None}
		# An approved quarter also carries its goals, for the achievement tab on the yearly screen.
		items = _approved_items(review["name"]) if review["docstatus"] == 1 else []
		result.append({"quarter": q, **review, "items": items})
	return result


def _approved_items(review_name):
	return frappe.get_all(
		"JH Goal Quarterly Review Item",
		filters={"parenttype": "JH Goal Quarterly Review", "parent": review_name},
		fields=list(QUARTER_ITEM_FIELDS),
		order_by="idx asc",
	)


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
