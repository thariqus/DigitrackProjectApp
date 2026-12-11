"""Goal plan settings (open year, planning window, open quarter).

They live in PMS Settings, next to the appraisal periods, so the yearly goal
plans and the yearly evaluation are set up in one place (Admin Settings).
"""

import frappe
from frappe import _

SETTINGS_DOCTYPE = "PMS Settings"


def goal_settings():
	values = frappe.db.get_singles_dict(SETTINGS_DOCTYPE)
	return frappe._dict(
		open_year=values.get("goal_open_year"),
		plan_window_open=bool(frappe.utils.cint(values.get("goal_plan_window_open"))),
		open_quarter=values.get("goal_open_quarter"),
	)


def plan_can_change(status, year):
	"""A draft yearly plan is changed and sent only while yearly planning is open for its year.
	A plan the manager rejected can always be fixed and sent again."""
	if status == "Rejected":
		return True
	settings = goal_settings()
	return settings.plan_window_open and str(year) == str(settings.open_year)


def check_plan_can_change(plan):
	if not plan_can_change(plan.status, plan.year):
		frappe.throw(_("Yearly planning for {0} is closed: a draft plan can no longer be changed or sent.").format(plan.year))


def open_year():
	return goal_settings().open_year


def open_quarter():
	return goal_settings().open_quarter


def default_year():
	"""The year reports and yearly screens open on: the Goal Plan Open Year,
	else the year of the current period row (settings saved before the goal plan existed)."""
	year = open_year()
	if year:
		return str(year)
	return frappe.db.get_value("PMS Settings Table", {"parent": SETTINGS_DOCTYPE, "is_current": 1}, "year")


def year_span(year):
	"""First From and last To of the year's period rows; empty when the year has none."""
	rows = frappe.get_all(
		"PMS Settings Table",
		filters={"parent": SETTINGS_DOCTYPE, "year": str(year)},
		fields=["from_date", "to_date"],
		ignore_permissions=True,
	)
	starts = [row.from_date for row in rows if row.from_date]
	ends = [row.to_date for row in rows if row.to_date]
	return frappe._dict(from_date=min(starts) if starts else None, to_date=max(ends) if ends else None)
