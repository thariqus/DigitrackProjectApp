# Copyright (c) 2026, Bytsolv and contributors
# For license information, please see license.txt

from frappe.model.document import Document


class LSPRegion(Document):
	"""A region of the LSP Portal (the LSP's Country / Region) and its QPS and Margin Support logic.
	Users are limited to regions with User Permissions on LSP Region (none = every region)."""

	def before_naming(self):
		# The masters and records use the region in upper case (UAE, RIYADH)
		self.region_name = " ".join((self.region_name or "").split()).upper()
