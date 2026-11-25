# Copyright (c) 2026, Bytsolv and contributors
# For license information, please see license.txt

import frappe
from frappe import _
from frappe.model.document import Document
from frappe.utils import formatdate


class JHTimesheetLeave(Document):
	"""A full day of leave marked on the employee's timesheet.

	It only explains an empty day (so it is not flagged as missing); leave approval and
	balances stay in HRMS. A day off cannot also have hours logged.
	"""

	def validate(self):
		self.validate_duplicate()
		self.validate_no_hours()

	def validate_duplicate(self):
		existing = frappe.db.exists(
			"JH Timesheet Leave",
			{"emp_id": self.emp_id, "leave_date": self.leave_date, "name": ["!=", self.name]},
		)
		if existing:
			frappe.throw(
				_("{0} is already marked as a day off for {1} ({2}).").format(
					formatdate(self.leave_date), self.emp_id, existing
				),
				frappe.DuplicateEntryError,
			)

	def validate_no_hours(self):
		if frappe.db.exists("JH Timesheet Entry", {"emp_id": self.emp_id, "entry_date": self.leave_date}):
			frappe.throw(
				_("Hours are logged on {0}. Clear them before marking the day as {1}.").format(
					formatdate(self.leave_date), self.leave_type
				)
			)
