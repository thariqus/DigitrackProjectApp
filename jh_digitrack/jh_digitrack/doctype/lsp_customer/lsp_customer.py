# Copyright (c) 2026, Bytsolv and contributors
# For license information, please see license.txt

import frappe
from frappe import _
from frappe.model.document import Document


class LSPCustomer(Document):
	"""Customer master for the LSP Portal: the Country / Channel / Hierarchy / Customer
	dropdowns of the Trade Expense and Display rows come from here.

	A customer code is not unique: one code can cover several outlets (different names) and
	the same customer can sit in more than one channel. Only an exact repeat is refused."""

	def validate(self):
		for fieldname in ("country", "channel", "hierarchy", "customer_code", "customer_name"):
			self.set(fieldname, (self.get(fieldname) or "").strip())
		self.validate_duplicate()

	def validate_duplicate(self):
		existing = frappe.db.exists(
			"LSP Customer",
			{
				"country": self.country,
				"channel": self.channel,
				"customer_code": self.customer_code,
				"customer_name": self.customer_name,
				"name": ["!=", self.name],
			},
		)
		if existing:
			frappe.throw(
				_("{0} - {1} already exists for {2} / {3}: {4}").format(
					self.customer_code, self.customer_name, self.country, self.channel, existing
				),
				frappe.DuplicateEntryError,
			)
