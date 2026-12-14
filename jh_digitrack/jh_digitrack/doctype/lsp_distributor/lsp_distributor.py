# Copyright (c) 2026, Bytsolv and contributors
# For license information, please see license.txt

import frappe
from frappe import _
from frappe.model.document import Document
from frappe.utils import validate_email_address


class LSPDistributor(Document):
	"""Distributor Mapping of the LSP Portal: the distributor of a Region and Brand. When an LSP is
	approved, its distributor Excel is emailed to ``email_to`` (``jh_digitrack.api.lsp_distributor``).
	One distributor per Region and Brand."""

	def validate(self):
		self.distributor_name = " ".join((self.distributor_name or "").split())
		self.email_to = _clean_emails(self.email_to, _("To"))
		self.email_cc = _clean_emails(self.email_cc, _("CC"))
		self.validate_duplicate()

	def validate_duplicate(self):
		existing = frappe.db.get_value(
			"LSP Distributor",
			{"country": self.country, "brand": self.brand, "name": ["!=", self.name]},
			"distributor_name",
		)
		if existing:
			frappe.throw(
				_("{0} / {1} already has a distributor: {2}").format(self.country, self.brand, existing),
				frappe.DuplicateEntryError,
			)


def email_list(value) -> list[str]:
	"""Email addresses of a To / CC field (one per line or separated by commas / semicolons)."""
	return [e.strip() for e in (value or "").replace(";", ",").replace("\n", ",").split(",") if e.strip()]


def _clean_emails(value, label) -> str:
	emails = email_list(value)
	bad = [e for e in emails if not validate_email_address(e)]
	if bad:
		frappe.throw(_("{0}: not a valid email address: {1}").format(label, ", ".join(bad)))
	return "\n".join(dict.fromkeys(emails))
