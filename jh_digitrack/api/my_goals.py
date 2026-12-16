"""The logged-in employee's yearly goal plan, for the J-Reflect "Self" screens."""

import frappe
from frappe import _
from frappe.utils import flt

from jh_digitrack.api.helpers.goal_access import check_uses_goal_plan, is_goal_admin, jh_user_of
from jh_digitrack.api.helpers.goal_achievement import max_pct
from jh_digitrack.api.helpers.goal_settings import check_plan_can_change, goal_settings, open_year, plan_can_change

QUARTERS = ("Q1", "Q2", "Q3", "Q4")
EDITABLE_STATUSES = ("Draft", "Rejected")
PLAN_FIELDS = (
	"name", "status", "docstatus", "employee_name", "manager_name", "total_weightage",
	"yearly_score", "employee_comment", "manager_comment", "weightage_revised_on", "weightage_revision_note",
)
QUARTER_ITEM_FIELDS = (
	"name", "plan_item", "perspective", "goal", "description", "measure", "uom", "direction", "weightage",
	"yearly_target", "target", "actual", "actual_entered", "achievement_pct", "weighted_score", "ytd_target", "ytd_actual", "ytd_pct",
)
GOAL_FIELDS = (
	"name", "perspective", "goal", "description", "measure", "uom", "direction", "weightage", "added_in", "yearly_target",
	"q1_target", "q2_target", "q3_target", "q4_target", "ytd_target", "actual_to_date", "achievement_pct", "weighted_score",
)


@frappe.whitelist(methods=["GET"])
def get_my_plan(year=None):
	me = _me()
	return plan_response(me, pick_year(goal_years([me]), [me], year))


def plan_response(employee, year=None):
	"""An employee's yearly plan with its quarters; shared by the employee's and the manager's screens."""
	settings = goal_settings()
	year = year or settings.open_year
	plan_name = _plan_name(employee, year)
	plan = frappe.get_doc("JH Goal Plan", plan_name) if frappe.db.exists("JH Goal Plan", plan_name) else None
	return {
		"year": year,
		"years": goal_years([employee]),
		"planning_open": bool(settings.plan_window_open) and str(year) == str(settings.open_year),
		"open_quarter": settings.open_quarter,
		"can_add_perspective": is_goal_admin(),
		"perspective_options": frappe.get_all(
			"JH Goal Perspective", filters={"disabled": 0}, order_by="sequence asc", pluck="name"
		),
		"plan": _plan_payload(plan) if plan else None,
		"quarters": _quarter_payload(plan) if plan else [],
		"periods": quarter_periods(year),
		"max_pct": max_pct(),
	}


@frappe.whitelist(methods=["POST"])
def save_my_plan(year, goals, employee_comment=None):
	me = _me()
	plan_name = _plan_name(me, year)
	if frappe.db.exists("JH Goal Plan", plan_name):
		doc = frappe.get_doc("JH Goal Plan", plan_name)
		if doc.docstatus != 0 or doc.status not in EDITABLE_STATUSES:
			frappe.throw(_("This plan is {0} and can no longer be changed.").format(doc.status))
		check_plan_can_change(doc)
	else:
		doc = frappe.new_doc("JH Goal Plan")
		doc.employee = me
		doc.year = str(year)

	doc.set("goals", [_goal_row(row) for row in frappe.parse_json(goals) or []])
	doc.employee_comment = employee_comment
	doc.save()
	return doc.name


@frappe.whitelist(methods=["GET"])
def get_my_quarter(quarter, year=None):
	me = _me()
	return quarter_response(me, quarter, pick_year(goal_years([me]), [me], year))


def quarter_response(employee, quarter, year=None):
	"""An employee's review for one quarter; before it is first saved, the goals come from the yearly plan."""
	quarter = _check_quarter(quarter)
	settings = goal_settings()
	year = year or settings.open_year
	plan_name = _plan_name(employee, year)
	plan = frappe.get_doc("JH Goal Plan", plan_name) if frappe.db.exists("JH Goal Plan", plan_name) else None
	response = {
		"year": year,
		"quarter": quarter,
		"is_open": settings.open_quarter == quarter,
		"plan_approved": False,
		"period": quarter_periods(year).get(quarter),
		"max_pct": max_pct(),
	}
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
	earlier = plan.approved_rows_by_goal(before=quarter)
	for item in items:
		# The quarter a goal was first added in (unset for goals from the approved plan).
		item["added_in"] = added_in.get(item["plan_item"]) or (None if item["plan_item"] else quarter)
		# The approved quarters before this one, so the screen can show YTD while editing.
		rows = earlier.get(item["plan_item"], []) if item["plan_item"] else []
		item["earlier_targets"] = [r.target for r in rows]
		item["earlier_actuals"] = [r.actual for r in rows]
		# Blank, not 0, until the employee enters it; a Text goal's actual is the manager's rating.
		if item.get("uom") != "Text" and not actual_was_entered(item):
			item["actual"] = None
		item.pop("actual_entered", None)
	status = review.status if review else "Not Started"
	ready = plan.is_quarter_ready(quarter)
	return {
		**response,
		"plan_approved": True,
		"previous_approved": ready,
		"name": review.name if review else None,
		"status": status,
		"editable": status in EDITABLE_STATUSES + ("Not Started",) and (bool(review) or (response["is_open"] and ready)),
		"items": items,
		"quarter_score": review.quarter_score if review else None,
		"ytd_score": review.ytd_score if review else None,
		"employee_comment": review.employee_comment if review else "",
		"manager_comment": review.manager_comment if review else "",
	}


@frappe.whitelist(methods=["POST"])
def save_my_quarter(quarter, items, employee_comment=None, year=None):
	quarter = _check_quarter(quarter)
	year = year or open_year()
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


def goal_years(employees):
	"""Years these employees have plans for, plus the open year."""
	years = set(frappe.get_all("JH Goal Plan", filters={"employee": ["in", employees or [""]]}, pluck="year"))
	years.add(open_year())
	return sorted((str(y) for y in years if y), reverse=True)


def pick_year(years, employees, year=None):
	"""The asked-for year when it exists, else the open year, so a year opened after the
	appraisal closed is the one the goal screens show; else the year worked on last."""
	if year and str(year) in years:
		return str(year)
	if open_year():
		return str(open_year())
	plans = frappe.get_all(
		"JH Goal Plan",
		filters={"employee": ["in", employees or [""]], "docstatus": ["<", 2]},
		fields=["name", "year", "modified"],
	)
	year_of = {plan.name: plan.year for plan in plans}
	activity = [(plan.modified, plan.year) for plan in plans]
	for review in frappe.get_all(
		"JH Goal Quarterly Review",
		filters={"goal_plan": ["in", list(year_of) or [""]], "docstatus": ["<", 2]},
		fields=["goal_plan", "modified"],
	):
		activity.append((review.modified, year_of[review.goal_plan]))
	return str(max(activity)[1] if activity else open_year())


def _planned_items(plan, quarter):
	"""The quarter's goals as the yearly plan has them, before a review is saved."""
	target_field = f"{quarter.lower()}_target"
	weightage = plan.starting_weightage(quarter)
	return [
		{"plan_item": g.name, "perspective": g.perspective, "goal": g.goal, "description": g.description,
		 "measure": g.measure, "uom": g.uom, "direction": g.direction, "weightage": weightage[g.name],
		 "yearly_target": g.yearly_target, "target": g.get(target_field), "actual": 0}
		for g in plan.goals
	]


def _quarter_item_row(row):
	values = {
		field: row.get(field)
		for field in ("plan_item", "perspective", "goal", "description", "measure", "uom")
	}
	values["direction"] = "D" if row.get("direction") == "D" else "U"
	for field in ("weightage", "target", "actual"):
		values[field] = flt(row.get(field))
	# The screen sends null for an empty actual and a number, 0 included, once one is typed.
	values["actual_entered"] = int(row.get("actual") not in (None, ""))
	return values


def actual_was_entered(item):
	"""Rows saved before Actual Entered existed count as entered when their actual is not 0."""
	return bool(item.get("actual_entered") or flt(item.get("actual")))


def _check_quarter(quarter):
	quarter = (quarter or "").upper()
	if quarter not in QUARTERS:
		frappe.throw(_("Unknown quarter {0}.").format(quarter))
	return quarter


def _goal_row(row):
	values = {field: row.get(field) for field in ("perspective", "goal", "description", "measure", "uom")}
	values["direction"] = "D" if row.get("direction") == "D" else "U"
	for field in ("weightage", "yearly_target", "q1_target", "q2_target", "q3_target", "q4_target"):
		values[field] = flt(row.get(field))
	return values


def _plan_payload(plan):
	payload = {field: plan.get(field) for field in PLAN_FIELDS}
	payload["editable"] = (
		plan.docstatus == 0 and plan.status in EDITABLE_STATUSES and plan_can_change(plan.status, plan.year)
	)
	# A draft left when yearly planning closed: the screen says why it cannot be changed.
	payload["planning_closed"] = plan.docstatus == 0 and plan.status == "Draft" and not payload["editable"]
	payload["approved_by_name"] = frappe.utils.get_fullname(plan.approved_by) if plan.approved_by else None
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


def quarter_periods(year):
	"""{quarter: {from, to}} from the PMS Settings period table; a quarter has a row once HR opened it."""
	rows = frappe.get_all(
		"PMS Settings Table",
		filters={"parent": "PMS Settings", "year": str(year)},
		fields=["quaterly", "from_date", "to_date"],
		ignore_permissions=True,
	)
	periods = {}
	for row in rows:
		quarter = (row.quaterly or "").split(" ")[-1]
		if quarter in QUARTERS and row.from_date and row.to_date:
			periods[quarter] = {"from": str(row.from_date), "to": str(row.to_date)}
	return periods


def _me():
	me = jh_user_of()
	if not me:
		frappe.throw(_("Your login is not linked to an employee record."), frappe.PermissionError)
	if not is_goal_admin() and "PMS User" not in frappe.get_roles():
		frappe.throw(_("You don't have access to J-Reflect."), frappe.PermissionError)
	check_uses_goal_plan(me)
	return me


def _plan_name(employee, year):
	return f"GP-{employee}-{year}"
