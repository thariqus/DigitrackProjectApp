# Copyright (c) 2026, Bytsolv and contributors
# For license information, please see license.txt

import frappe
from frappe import _
from frappe.model.document import Document


class JHTimesheetAssignment(Document):
	"""Puts one employee on one project so they can log hours against it.

	Created and removed automatically from the JH Project Participant List
	(jh_digitrack.api.timesheet.sync_project_assignments). The project creator is always its admin;
	the System Manager can tick Admin to add more.
	`project_id` links to JH Project; `project_name` and `project_description` are fetched from it
	(the timesheet API reads them live). Hours live in JH Timesheet Entry, one row per assignment per day.
	"""

	def validate(self):
		self.set_project_details()
		self.validate_participant()
		self.validate_duplicate()
		self.validate_key_change()

	def set_project_details(self):
		# Frappe skips the "does it exist" check on a Link that also fetches fields
		# when the record is missing, so look the project up here.
		project = frappe.db.get_value(
			"JH Project", self.project_id, ["project_name", "project_description"], as_dict=True
		)
		if not project:
			frappe.throw(_("Project {0} does not exist.").format(self.project_id), frappe.LinkValidationError)
		self.project_name = project.project_name
		self.project_description = (
			frappe.utils.sanitize_html(project.project_description, always_sanitize=True)
			if project.project_description
			else None
		)

	def validate_participant(self):
		# Checked when the employee or project is set, not on later edits (e.g. the Admin tick):
		# someone removed from the project keeps an assignment that already has hours.
		before = None if self.is_new() else self.get_doc_before_save()
		if before and before.emp_id == self.emp_id and before.project_id == self.project_id:
			return
		from jh_digitrack.api.timesheet import project_participants

		if self.emp_id not in project_participants(self.project_id):
			frappe.throw(
				_("Employee {0} is not on the Participant List of project {1}. Add them to the project instead.").format(
					self.emp_id, self.project_id
				)
			)

	def validate_duplicate(self):
		existing = frappe.db.exists(
			"JH Timesheet Assignment",
			{"emp_id": self.emp_id, "project_id": self.project_id, "name": ["!=", self.name]},
		)
		if existing:
			frappe.throw(
				_("Employee {0} is already assigned to project {1} ({2}).").format(
					self.emp_id, self.project_id, existing
				),
				frappe.DuplicateEntryError,
			)

	def validate_key_change(self):
		# Logged hours belong to this employee on this project; moving them would
		# silently re-attribute past timesheets, so require a new assignment instead.
		if self.is_new() or not self.has_logged_hours():
			return
		before = self.get_doc_before_save()
		if before and (before.emp_id != self.emp_id or before.project_id != self.project_id):
			frappe.throw(
				_("Hours are already logged on this assignment, so its Emp ID and Project ID cannot change. Create a new assignment instead.")
			)

	def on_trash(self):
		if self.has_logged_hours():
			frappe.throw(_("Hours are already logged on this assignment, so it cannot be deleted."))

	def has_logged_hours(self):
		return bool(frappe.db.exists("JH Timesheet Entry", {"assignment": self.name}))
