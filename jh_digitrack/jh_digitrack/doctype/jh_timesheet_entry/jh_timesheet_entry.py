# Copyright (c) 2026, Bytsolv and contributors
# For license information, please see license.txt

import frappe
from frappe import _
from frappe.model.document import Document
from frappe.utils import flt, formatdate

MAX_HOURS_PER_DAY = 24


class JHTimesheetEntry(Document):
	"""Hours one employee worked on one project on one day (one row per assignment per date).

	The edit window (current month, previous month until the 7th) is enforced in
	jh_digitrack.api.timesheet, so a System Manager can still correct any day from Desk.
	"""

	def validate(self):
		self.hours = flt(self.hours, 2)
		if not 0 < self.hours <= MAX_HOURS_PER_DAY:
			frappe.throw(_("Hours must be more than 0 and at most {0}.").format(MAX_HOURS_PER_DAY))
		self.validate_duplicate()
		self.validate_not_day_off()
		self.validate_daily_total()

	def validate_not_day_off(self):
		leave_type = frappe.db.get_value(
			"JH Timesheet Leave", {"emp_id": self.emp_id, "leave_date": self.entry_date}, "leave_type"
		)
		if leave_type:
			frappe.throw(
				_("{0} is marked as {1} for {2}, so hours cannot be logged on it.").format(
					formatdate(self.entry_date), leave_type, self.emp_id
				)
			)

	def validate_duplicate(self):
		existing = frappe.db.exists(
			"JH Timesheet Entry",
			{"assignment": self.assignment, "entry_date": self.entry_date, "name": ["!=", self.name]},
		)
		if existing:
			frappe.throw(
				_("Hours for this assignment on {0} are already logged ({1}).").format(
					formatdate(self.entry_date), existing
				),
				frappe.DuplicateEntryError,
			)

	def validate_daily_total(self):
		other_hours = frappe.db.get_all(
			"JH Timesheet Entry",
			filters={"emp_id": self.emp_id, "entry_date": self.entry_date, "name": ["!=", self.name]},
			pluck="hours",
		)
		total = flt(sum(other_hours) + self.hours, 2)
		if total > MAX_HOURS_PER_DAY:
			frappe.throw(
				_("Total hours for {0} on {1} would be {2}, more than {3}.").format(
					self.emp_id, formatdate(self.entry_date), total, MAX_HOURS_PER_DAY
				)
			)
