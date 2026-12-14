# Copyright (c) 2026, Bytsolv and contributors
# For license information, please see license.txt

import frappe
from frappe import _
from frappe.model.document import Document

KEY_FIELDS = ("country", "channel", "article_code", "article_name", "uom")


def clean(value) -> str:
	"""Trim, and turn the non-breaking spaces of spreadsheet exports into plain spaces."""
	return " ".join(str(value or "").replace("\xa0", " ").split())


class LSPPTTCost(Document):
	"""Article price master for the LSP Portal: the brand's articles in the Article dropdowns of the
	Trade Expense rows and their Original PTT and Cost ("From System") per Region, Channel, Article and UOM.
	A code can have a second, promotional line ("... PRICE OFF", "(Promo)"), so the name is part of the key."""

	def validate(self):
		for fieldname in ("country", "channel", "article_code", "article_name"):
			self.set(fieldname, clean(self.get(fieldname)))
		self.uom = self.uom or "EA"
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
			"LSP PTT Cost", {**{f: self.get(f) for f in KEY_FIELDS}, "name": ["!=", self.name]}
		)
		if existing:
			frappe.throw(
				_("Article {0} - {1} ({2}) already has a price for {3} / {4}: {5}").format(
					self.article_code, self.article_name, self.uom, self.country, self.channel, existing
				),
				frappe.DuplicateEntryError,
			)
