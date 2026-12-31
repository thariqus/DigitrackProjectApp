"""Who may use DigiSign: people with the JH Digi Sign role, and System Managers."""

import frappe
from frappe import _

DIGISIGN_ROLE = "JH Digi Sign"
ACCESS_ROLES = (DIGISIGN_ROLE, "System Manager")


def has_digisign_access(user: str) -> bool:
	return bool(set(ACCESS_ROLES) & set(frappe.get_roles(user)))


def require_digisign_access():
	"""First check of every DigiSign method."""
	if frappe.session.user == "Guest":
		frappe.throw(_("Please log in."), frappe.PermissionError)
	if not has_digisign_access(frappe.session.user):
		frappe.throw(_("You have no access to DigiSign. Please contact admin."), frappe.PermissionError)


def users_with_access() -> list[str]:
	"""Enabled logins that can open DigiSign."""
	users = frappe.get_all(
		"Has Role", filters={"parenttype": "User", "role": ["in", ACCESS_ROLES]}, pluck="parent", distinct=True)
	return frappe.get_all("User", filters={"name": ["in", users or [""]], "enabled": 1}, pluck="name")


def login_problem(user: str) -> str | None:
	"""Why this login cannot act on a request now; None when it can."""
	if not frappe.db.get_value("User", user, "enabled"):
		return _("their login is disabled")
	if not has_digisign_access(user):
		return _("they have no access to DigiSign")
	return None
