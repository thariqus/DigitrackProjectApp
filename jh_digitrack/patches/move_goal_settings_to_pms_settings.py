"""Copy the goal plan settings from JH Goal Settings into PMS Settings."""

import frappe


def execute():
	if not frappe.db.table_exists("Singles") or not frappe.db.exists("DocType", "JH Goal Settings"):
		return
	old = frappe.db.get_singles_dict("JH Goal Settings")
	if not old:
		return
	frappe.db.set_single_value(
		"PMS Settings",
		{
			"goal_open_year": old.get("open_year"),
			"goal_plan_window_open": frappe.utils.cint(old.get("plan_window_open")),
			"goal_open_quarter": old.get("open_quarter"),
		},
	)
