# Copyright (c) 2026, Bytsolv and contributors
# For license information, please see license.txt

import frappe
from frappe import _
from frappe.model.document import Document
from frappe.utils import sanitize_html

# Saved through jh_digitrack.api.adhoc_template.


class JHAdhocRequestTemplate(Document):
	def validate(self):
		self.template_name = sanitize_html((self.template_name or "").strip())
		self.subject = sanitize_html((self.subject or "").strip())
		self.description = sanitize_html((self.description or "").strip())
		if not self.approvers:
			frappe.throw(_("A template needs at least one approver."))
		# Set from the rows: the requester picks who signs, approver by approver.
		self.signature_required = int(any(r.sign_required for r in self.approvers))
		clash = frappe.db.exists(
			"JH Adhoc Request Template",
			{"owner_user": self.owner_user, "template_name": self.template_name, "name": ["!=", self.name]},
		)
		if clash:
			frappe.throw(_("You already have a template named {0}.").format(self.template_name))
		approvers = [r.approver for r in self.approvers]
		if len(approvers) != len(set(approvers)):
			frappe.throw(_("An approver is listed twice."))
		owner_emp = frappe.db.get_value("JH User Master", {"user": self.owner_user})
		if owner_emp in approvers:
			frappe.throw(_("You cannot be an approver on your own request."))
