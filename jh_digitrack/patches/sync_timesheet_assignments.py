import frappe

from jh_digitrack.api.timesheet import sync_project_assignments


def execute():
	"""Create Time Sheet assignments for everyone already on a JH Project's Participant List."""
	for name in frappe.get_all("JH Project", pluck="name"):
		sync_project_assignments(frappe.get_doc("JH Project", name))
