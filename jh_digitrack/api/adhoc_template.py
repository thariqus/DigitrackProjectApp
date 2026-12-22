"""Saved request templates: a person's own reusable request (subject, description, amount,
approvers in order, hierarchy sort). Choosing one fills the New Request form; the requester
then changes only what differs, usually the subject or description."""

import frappe
from frappe import _
from frappe.utils import cint, flt

from jh_digitrack.api.adhoc_approval import _order, _parse_list
from jh_digitrack.api.helpers.adhoc_flow import approver_info

TEMPLATE = "JH Adhoc Request Template"


@frappe.whitelist(methods=["GET"])
def list_templates():
	_require_login()
	names = frappe.get_all(TEMPLATE, filters={"owner_user": frappe.session.user}, order_by="template_name asc", pluck="name")
	return [_as_dict(frappe.get_doc(TEMPLATE, n)) for n in names]


@frappe.whitelist(methods=["POST"])
def save_template(template_name: str, approvers, subject: str = "", description: str = "",
		has_amount=0, amount=None, currency=None, sort_by_hierarchy=0, signers=None, approval_mode="Sequential"):
	"""Create a template, or overwrite my template with the same name."""
	_require_login()
	template_name = (template_name or "").strip()
	if not template_name:
		frappe.throw(_("Give the template a name."))
	existing = frappe.db.get_value(TEMPLATE, {"owner_user": frappe.session.user, "template_name": template_name})
	doc = frappe.get_doc(TEMPLATE, existing) if existing else frappe.new_doc(TEMPLATE)
	has_amount = cint(has_amount)
	doc.update({
		"template_name": template_name,
		"owner_user": frappe.session.user,
		"subject": subject,
		"description": description,
		"has_amount": has_amount,
		"amount": flt(amount) if has_amount else 0,
		"currency": (currency or "AED") if has_amount else None,
		**_order(approval_mode, sort_by_hierarchy),
	})
	doc.set("approvers", [])
	signers = set(_parse_list(signers) if signers else [])
	for level, emp in enumerate(_parse_list(approvers), start=1):
		info = approver_info(emp)
		doc.append("approvers", {
			"level": level, "approver": info.name, "approver_name": info.full_name, "approver_user": info.user,
			"status": "Waiting", "sign_required": int(emp in signers),
		})
	doc.save(ignore_permissions=True)
	return _as_dict(doc)


@frappe.whitelist(methods=["POST"])
def delete_template(name: str):
	_require_login()
	if frappe.db.get_value(TEMPLATE, name, "owner_user") != frappe.session.user:
		frappe.throw(_("You can delete only your own templates."), frappe.PermissionError)
	frappe.delete_doc(TEMPLATE, name, ignore_permissions=True)
	return list_templates()


def _as_dict(doc) -> dict:
	"""The template, with approvers who are no longer active dropped and flagged."""
	active = set(frappe.get_all("JH User Master", filters={"active": 1, "name": ["in", [r.approver for r in doc.approvers] or [""]]}, pluck="name"))
	rows = sorted(doc.approvers, key=lambda r: r.level)
	return {
		"name": doc.name,
		"template_name": doc.template_name,
		"subject": doc.subject or "",
		"description": doc.description or "",
		"has_amount": doc.has_amount,
		"amount": doc.amount,
		"currency": doc.currency,
		"sort_by_hierarchy": doc.sort_by_hierarchy,
		"approval_mode": doc.approval_mode or "Sequential",
		"signature_required": doc.signature_required,
		"approvers": [
			{"employee": r.approver, "full_name": r.approver_name, "sign": bool(r.sign_required)}
			for r in rows if r.approver in active
		],
		"inactive_approvers": [r.approver_name for r in rows if r.approver not in active],
	}


def _require_login():
	if frappe.session.user == "Guest":
		frappe.throw(_("Please log in."), frappe.PermissionError)
