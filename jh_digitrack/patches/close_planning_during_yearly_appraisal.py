import frappe
from frappe.utils import cint


def execute():
	"""Yearly planning and the yearly appraisal cannot both be on: the appraisal closes planning.
	Settings saved before that rule may have both on, which blocked every Admin Settings save."""
	values = frappe.db.get_singles_dict("PMS Settings")
	if cint(values.get("enable_yearly_appraisal")) and cint(values.get("goal_plan_window_open")):
		frappe.db.set_single_value("PMS Settings", "goal_plan_window_open", 0)
