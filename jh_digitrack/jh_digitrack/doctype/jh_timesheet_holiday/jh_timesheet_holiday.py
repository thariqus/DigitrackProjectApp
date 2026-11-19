# Copyright (c) 2026, Bytsolv and contributors
# For license information, please see license.txt

import frappe
from frappe import _
from frappe.model.document import Document
from frappe.utils import formatdate, sanitize_html


class JHTimesheetHoliday(Document):
	"""A public holiday, added by the System Manager.

	The timesheet shades it red with this name. Employees can still log hours on it (if they
	worked), it is never flagged as a missing day, and it does not take leave.
	"""

	def validate(self):
		self.holiday_name = sanitize_html((self.holiday_name or "").strip())
		if not self.holiday_name:
			frappe.throw(_("Holiday Name is required."))
		self.validate_duplicate()

	def validate_duplicate(self):
		existing = frappe.db.get_value(
			"JH Timesheet Holiday",
			{"holiday_date": self.holiday_date, "name": ["!=", self.name]},
			"holiday_name",
		)
		if existing:
			frappe.throw(
				_("{0} is already a holiday ({1}).").format(formatdate(self.holiday_date), existing),
				frappe.DuplicateEntryError,
			)
