# Copyright (c) 2026, Bytsolv and contributors
# For license information, please see license.txt

import calendar

import frappe
from frappe import _
from frappe.model.document import Document
from frappe.utils import cint, flt, getdate

# "jan" / "january" / "1" -> month number
MONTHS = {
	**{calendar.month_abbr[m].lower(): m for m in range(1, 13)},
	**{calendar.month_name[m].lower(): m for m in range(1, 13)},
	**{str(m): m for m in range(1, 13)},
}


class LSPTarget(Document):
	"""Monthly budget target per Country / Brand. One target per Country, Brand and month."""

	def validate(self):
		self.country = (self.country or "").strip()
		self.validate_country()
		self.set_target_month()
		self.validate_duplicate()

	def validate_country(self):
		# The lookup ignores case; keep the master's spelling ("Riyadh" -> "RIYADH") so it matches the LSP
		country = frappe.db.get_value("LSP Customer", {"country": self.country}, "country")
		if not country:
			frappe.throw(_("Country {0} has no customers in the LSP Customer master.").format(self.country))
		self.country = country

	def set_target_month(self):
		month = (self.month or "").strip().lower()
		# Spreadsheets can send a month number as "1.0"
		number = MONTHS.get(month) or MONTHS.get(str(cint(flt(month))))
		if not number:
			frappe.throw(_("Month {0} is not valid. Use Jan, January or 1.").format(self.month))
		if not 2000 <= cint(self.year) <= 2100:
			frappe.throw(_("Year {0} is not valid.").format(self.year))
		self.month = calendar.month_abbr[number]
		self.target_month = getdate(f"{cint(self.year)}-{number:02d}-01")

	def validate_duplicate(self):
		existing = frappe.db.exists(
			"LSP Target",
			{"country": self.country, "brand": self.brand, "target_month": self.target_month, "name": ["!=", self.name]},
		)
		if existing:
			frappe.throw(
				_("A target for {0} / {1} / {2} {3} already exists: {4}").format(
					self.country, self.brand, self.month, self.year, existing
				),
				frappe.DuplicateEntryError,
			)
