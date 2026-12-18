# Copyright (c) 2026, Bytsolv and contributors
# For license information, please see license.txt

import frappe
from frappe import _
from frappe.model.document import Document
from frappe.utils import flt, sanitize_html

# Flow changes (approve, reject, add approvers) go through jh_digitrack.api.adhoc_approval.


class JHAdhocRequest(Document):
	def validate(self):
		self.subject = sanitize_html((self.subject or "").strip())
		self.description = sanitize_html((self.description or "").strip())
		if not self.subject or not self.description:
			frappe.throw(_("Subject and description are required."))
		if self.has_amount and flt(self.amount) <= 0:
			frappe.throw(_("Enter an amount greater than zero."))
		if not self.approvers:
			frappe.throw(_("Add at least one approver."))
		self._validate_approvers()
		# Set from the rows: the requester picks who signs, approver by approver.
		self.signature_required = int(any(r.sign_required for r in self.approvers))

	def before_submit(self):
		if self.status != "Approved" or any(r.status != "Approved" for r in self.approvers):
			frappe.throw(_("A request is submitted only when every approver has approved it."))

	def _validate_approvers(self):
		seen = set()
		for row in self.approvers:
			if row.approver_user == self.requester_user:
				frappe.throw(_("You cannot approve your own request."))
			if row.approver in seen:
				frappe.throw(_("{0} is listed twice as an approver.").format(row.approver_name))
			seen.add(row.approver)
