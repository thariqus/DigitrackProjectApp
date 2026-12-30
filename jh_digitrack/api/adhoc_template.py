"""Saved request templates: a person's own reusable request (subject, description, amount,
levels with their approvers). Choosing one fills the New Request form; the requester
then changes only what differs, usually the subject or description."""

import frappe
from frappe import _
from frappe.utils import cint, flt

from jh_digitrack.api.helpers.adhoc_access import require_digisign_access
from jh_digitrack.api.helpers.adhoc_flow import approver_info, approver_problem
from jh_digitrack.api.helpers.adhoc_levels import by_level, parse_levels
from jh_digitrack.api.helpers.adhoc_text import to_plain, to_stored

TEMPLATE = "JH Adhoc Request Template"


@frappe.whitelist(methods=["GET"])
def list_templates():
	require_digisign_access()
	names = frappe.get_all(TEMPLATE, filters={"owner_user": frappe.session.user}, order_by="template_name asc", pluck="name")
	return [_as_dict(frappe.get_doc(TEMPLATE, n)) for n in names]


@frappe.whitelist(methods=["POST"])
def save_template(template_name: str, levels, subject: str = "", description: str = "",
		has_amount=0, amount=None, currency=None):
	"""Create a template, or overwrite my template with the same name."""
	require_digisign_access()
	template_name = (template_name or "").strip()
	if not template_name:
		frappe.throw(_("Give the template a name."))
	existing = frappe.db.get_value(TEMPLATE, {"owner_user": frappe.session.user, "template_name": template_name})
	doc = frappe.get_doc(TEMPLATE, existing) if existing else frappe.new_doc(TEMPLATE)
	has_amount = cint(has_amount)
	doc.update({
		"template_name": template_name,
		"owner_user": frappe.session.user,
		"subject": to_stored(subject),
		"description": to_stored(description),
		"has_amount": has_amount,
		"amount": flt(amount) if has_amount else 0,
		"currency": (currency or "AED") if has_amount else None,
	})
	doc.set("approvers", [])
	for number, level in enumerate(parse_levels(levels), start=1):
		for member in level["approvers"]:
			info = approver_info(member["employee"])
			doc.append("approvers", {
				"level": number, "level_name": level["name"], "approver": info.name, "approver_name": info.full_name,
				"approver_user": info.user, "status": "Waiting", "sign_required": member["sign"],
			})
	doc.save(ignore_permissions=True)
	return _as_dict(doc)


@frappe.whitelist(methods=["POST"])
def delete_template(name: str):
	require_digisign_access()
	if frappe.db.get_value(TEMPLATE, name, "owner_user") != frappe.session.user:
		frappe.throw(_("You can delete only your own templates."), frappe.PermissionError)
	frappe.delete_doc(TEMPLATE, name, ignore_permissions=True)
	return list_templates()


def _as_dict(doc) -> dict:
	"""The template, with approvers who can no longer approve (left, login disabled, no DigiSign role) dropped and flagged."""
	active = {r.approver for r in doc.approvers if not approver_problem(r.approver)}
	return {
		"name": doc.name,
		"template_name": doc.template_name,
		"subject": to_plain(doc.subject),
		"description": to_plain(doc.description),
		"has_amount": doc.has_amount,
		"amount": doc.amount,
		"currency": doc.currency,
		"signature_required": doc.signature_required,
		"levels": [level for level in (_level_dict(rows, active) for rows in by_level(doc.approvers)) if level["approvers"]],
		"inactive_approvers": [r.approver_name for r in doc.approvers if r.approver not in active],
	}


def _level_dict(rows: list, active: set) -> dict:
	return {
		"name": rows[0].level_name or "",
		"approvers": [
			{"employee": r.approver, "full_name": r.approver_name, "sign": bool(r.sign_required)} for r in rows if r.approver in active
		],
	}
