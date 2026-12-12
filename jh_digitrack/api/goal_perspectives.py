"""Perspectives are shared by every employee's plan; only a goal admin adds them."""

import frappe
from frappe import _

from jh_digitrack.api.helpers.goal_access import is_goal_admin


@frappe.whitelist(methods=["POST"])
def add_perspective(perspective_name):
	if not is_goal_admin():
		frappe.throw(_("Only an admin can add a perspective."), frappe.PermissionError)
	perspective_name = frappe.utils.strip_html(str(perspective_name or "")).strip()
	if not perspective_name:
		frappe.throw(_("Enter the perspective name."))
	if frappe.db.exists("JH Goal Perspective", {"perspective_name": perspective_name}):
		frappe.throw(_("Perspective {0} already exists.").format(frappe.bold(perspective_name)))
	last = frappe.get_all("JH Goal Perspective", fields=["sequence"], order_by="sequence desc", limit=1)
	doc = frappe.get_doc({
		"doctype": "JH Goal Perspective", "perspective_name": perspective_name,
		"sequence": (last[0].sequence or 0) + 1 if last else 1,
	})
	doc.insert()
	return doc.name
