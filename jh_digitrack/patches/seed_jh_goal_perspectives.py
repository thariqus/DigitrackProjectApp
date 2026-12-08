import frappe

# The perspectives in the goal sheet (PMS 2.0.xlsx).
PERSPECTIVES = ["Finance", "People", "Organisation", "Special Project"]


def execute():
	for sequence, name in enumerate(PERSPECTIVES, start=1):
		if not frappe.db.exists("JH Goal Perspective", name):
			frappe.get_doc(
				{"doctype": "JH Goal Perspective", "perspective_name": name, "sequence": sequence}
			).insert(ignore_permissions=True)
