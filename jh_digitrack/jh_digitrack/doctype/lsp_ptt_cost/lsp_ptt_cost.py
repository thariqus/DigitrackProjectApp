# Copyright (c) 2026, Bytsolv and contributors
# For license information, please see license.txt

import frappe
from frappe import _
from frappe.model.document import Document


class LSPPTTCost(Document):
	"""Article price master for the LSP Portal: the Article dropdowns of the Sell In and FOC rows
	and their Original PTT and Cost ("From System"). One price per Country, Channel, Article Code
	and Article Name: a code can have a second, promotional line ("... PRICE OFF", "(Promo)")."""

	def validate(self):
		for fieldname in ("country", "channel", "article_code", "article_name"):
			self.set(fieldname, (self.get(fieldname) or "").strip())
		self.match_customer_master()
		self.validate_duplicate()

	def match_customer_master(self):
		"""Country and Channel must be in the LSP Customer master. The lookup ignores case; keep the
		master's spelling ("Riyadh" -> "RIYADH") so the price matches the LSP's rows."""
		row = frappe.db.get_value(
			"LSP Customer", {"country": self.country, "channel": self.channel}, ["country", "channel"], as_dict=True
		)
		if not row:
			frappe.throw(
				_("{0} / {1} has no customers in the LSP Customer master.").format(self.country, self.channel)
			)
		self.country, self.channel = row.country, row.channel

	def validate_duplicate(self):
		existing = frappe.db.exists(
			"LSP PTT Cost",
			{
				"country": self.country,
				"channel": self.channel,
				"article_code": self.article_code,
				"article_name": self.article_name,
				"name": ["!=", self.name],
			},
		)
		if existing:
			frappe.throw(
				_("Article {0} - {1} already has a price for {2} / {3}: {4}").format(
					self.article_code, self.article_name, self.country, self.channel, existing
				),
				frappe.DuplicateEntryError,
			)
