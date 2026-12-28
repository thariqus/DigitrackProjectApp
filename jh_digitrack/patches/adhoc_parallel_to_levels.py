"""Ad-hoc requests now run on levels: everyone in a level is asked together.

"All together" (Parallel) requests and templates gave each approver their own level number.
They are one level, so put everyone in level 1. "One by one" already has one person per level.
"""

import frappe

ROWS = "JH Adhoc Request Approver"


def execute():
	for doctype in ("JH Adhoc Request", "JH Adhoc Request Template"):
		names = frappe.get_all(doctype, filters={"approval_mode": "Parallel"}, pluck="name")
		if not names:
			continue
		frappe.db.set_value(ROWS, {"parenttype": doctype, "parent": ["in", names]}, "level", 1, update_modified=False)
		if doctype == "JH Adhoc Request":
			frappe.db.set_value(doctype, {"name": ["in", names], "status": "Pending"}, "current_level", 1, update_modified=False)
		# Converted, so running this again leaves levels added later alone.
		frappe.db.set_value(doctype, {"name": ["in", names]}, "approval_mode", "Sequential", update_modified=False)
