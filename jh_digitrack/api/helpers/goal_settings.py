"""Goal plan settings (open year, planning window, open quarter).

They live in PMS Settings, next to the appraisal periods, so the yearly goal
plans and the yearly evaluation are set up in one place (Admin Settings).
"""

import frappe

SETTINGS_DOCTYPE = "PMS Settings"


def goal_settings():
	values = frappe.db.get_singles_dict(SETTINGS_DOCTYPE)
	return frappe._dict(
		open_year=values.get("goal_open_year"),
		plan_window_open=bool(frappe.utils.cint(values.get("goal_plan_window_open"))),
		open_quarter=values.get("goal_open_quarter"),
	)


def open_year():
	return goal_settings().open_year


def open_quarter():
	return goal_settings().open_quarter
