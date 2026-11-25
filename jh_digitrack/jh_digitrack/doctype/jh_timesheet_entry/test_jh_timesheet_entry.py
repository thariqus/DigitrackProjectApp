# Copyright (c) 2026, Bytsolv and Contributors
# See license.txt

import unittest
from datetime import date
from unittest.mock import patch

import frappe
from frappe.tests.utils import FrappeTestCase

from jh_digitrack.api import timesheet

TODAY = date(2026, 12, 5)


def _employees(count):
	"""JH User Master rows with a login that is not System Manager (so admin rules apply)
	and no existing timesheet assignment (so site data can't change what they see)."""
	assigned = set(frappe.get_all("JH Timesheet Assignment", pluck="emp_id"))
	rows = frappe.db.get_all("JH User Master", filters={"user": ["is", "set"]}, fields=["name", "user"], limit=100)
	rows = [r for r in rows if r.name not in assigned and "System Manager" not in frappe.get_roles(r.user)]
	if len(rows) < count:
		raise unittest.SkipTest("Needs JH User Master records linked to non-System Manager users")
	return rows[:count]


class TestEditWindow(FrappeTestCase):
	def test_current_month_up_to_today(self):
		self.assertTrue(timesheet.is_date_editable(date(2026, 12, 1), TODAY))
		self.assertTrue(timesheet.is_date_editable(TODAY, TODAY))
		self.assertFalse(timesheet.is_date_editable(date(2026, 12, 6), TODAY))

	def test_previous_month_until_grace_day(self):
		self.assertTrue(timesheet.is_date_editable(date(2026, 11, 30), date(2026, 12, 7)))
		self.assertFalse(timesheet.is_date_editable(date(2026, 11, 30), date(2026, 12, 8)))
		# January edits December of the previous year
		self.assertTrue(timesheet.is_date_editable(date(2026, 12, 31), date(2027, 1, 7)))

	def test_older_months_locked(self):
		self.assertFalse(timesheet.is_date_editable(date(2026, 10, 31), TODAY))


class TestOffDays(FrappeTestCase):
	def test_sundays_and_first_third_saturdays(self):
		# November 2026 starts on a Sunday.
		self.assertTrue(timesheet.is_off_day(date(2026, 11, 1)))  # Sunday
		self.assertFalse(timesheet.is_off_day(date(2026, 11, 2)))  # Monday
		self.assertTrue(timesheet.is_off_day(date(2026, 11, 7)))  # 1st Saturday
		self.assertFalse(timesheet.is_off_day(date(2026, 11, 14)))  # 2nd Saturday
		self.assertTrue(timesheet.is_off_day(date(2026, 11, 21)))  # 3rd Saturday
		self.assertFalse(timesheet.is_off_day(date(2026, 11, 28)))  # 4th Saturday
		# August 2026 starts on a Saturday: the 1st and 15th are off, the 8th, 22nd and 29th are not.
		self.assertTrue(timesheet.is_off_day(date(2026, 8, 1)))
		self.assertFalse(timesheet.is_off_day(date(2026, 8, 8)))
		self.assertTrue(timesheet.is_off_day(date(2026, 8, 15)))
		self.assertFalse(timesheet.is_off_day(date(2026, 8, 29)))


def _project(project_name, participants=()):
	return (
		frappe.get_doc(
			{
				"doctype": "JH Project",
				"project_name": project_name,
				"status": "Open",
				"participants": [{"employee": e.name} for e in participants],
			}
		)
		.insert()
		.name
	)


def _assignment(employee, project_id):
	return frappe.db.get_value("JH Timesheet Assignment", {"emp_id": employee.name, "project_id": project_id})


class TestTimesheetApi(FrappeTestCase):
	def setUp(self):
		# Cleanups run last-in first-out, so this rollback runs after everything else.
		self.addCleanup(frappe.db.rollback)
		frappe.set_user("Administrator")
		self.admin, self.member = _employees(2)
		# Assignments are created from the projects' Participant Lists.
		self.p1 = _project("TS Test 1", [self.admin, self.member])
		self.p2 = _project("TS Test 2", [self.admin])
		self.a1, self.a2, self.b1 = (
			_assignment(self.admin, self.p1),
			_assignment(self.admin, self.p2),
			_assignment(self.member, self.p1),
		)
		frappe.db.set_value("JH Timesheet Assignment", self.a1, "is_admin", 1)
		patcher = patch.object(timesheet, "_today", return_value=TODAY)
		patcher.start()
		self.addCleanup(patcher.stop)
		self.addCleanup(frappe.set_user, "Administrator")

	def _assign(self, employee, project_id, is_admin=0):
		return frappe.get_doc(
			{
				"doctype": "JH Timesheet Assignment",
				"project_id": project_id,
				"emp_id": employee.name,
				"is_admin": is_admin,
			}
		).insert().name

	def test_duplicate_assignment(self):
		with self.assertRaises(frappe.DuplicateEntryError):
			self._assign(self.admin, self.p1)

	def test_save_update_clear(self):
		frappe.set_user(self.admin.user)
		data = timesheet.save_my_timesheet(
			"2026-11",
			[{"assignment": self.a1, "date": "2026-11-03", "hours": 6}, {"assignment": self.a2, "date": "2026-11-03", "hours": 2.5}],
		)
		totals = {r["assignment"]: r["total"] for r in data["rows"]}
		self.assertEqual(totals, {self.a1: 6, self.a2: 2.5})

		# Moving hours between projects on one day is checked on the final state.
		timesheet.save_my_timesheet(
			"2026-11",
			[{"assignment": self.a1, "date": "2026-11-03", "hours": 20}, {"assignment": self.a2, "date": "2026-11-03", "hours": 4}],
		)
		data = timesheet.save_my_timesheet("2026-11", [{"assignment": self.a2, "date": "2026-11-03", "hours": ""}])
		self.assertEqual({r["assignment"]: r["total"] for r in data["rows"]}, {self.a1: 20, self.a2: 0})

	def test_daily_limit(self):
		frappe.set_user(self.admin.user)
		with self.assertRaises(frappe.ValidationError):
			timesheet.save_my_timesheet(
				"2026-11",
				[{"assignment": self.a1, "date": "2026-11-03", "hours": 20}, {"assignment": self.a2, "date": "2026-11-03", "hours": 5}],
			)

	def test_locked_and_foreign_cells(self):
		frappe.set_user(self.admin.user)
		for entry in (
			{"assignment": self.a1, "date": "2026-12-06", "hours": 1},  # future
			{"assignment": self.a1, "date": "2026-10-31", "hours": 1},  # two months back
		):
			with self.assertRaises(frappe.ValidationError):
				timesheet.save_my_timesheet("2026-11", [entry])
		with self.assertRaises(frappe.PermissionError):
			timesheet.save_my_timesheet("2026-11", [{"assignment": self.b1, "date": "2026-11-03", "hours": 1}])

	def test_download_access(self):
		frappe.set_user(self.member.user)
		with self.assertRaises(frappe.PermissionError):
			timesheet.download_timesheet("2026-11")

		frappe.set_user(self.admin.user)
		with self.assertRaises(frappe.PermissionError):
			timesheet.download_timesheet("2026-11", self.p2)
		timesheet.download_timesheet("2026-11", self.p1)
		self.assertTrue(frappe.response.filename.endswith(".xlsx"))
		# Future months are not open, in the download as in the team view.
		with self.assertRaises(frappe.ValidationError):
			timesheet.download_timesheet("2027-01", self.p1)

	def test_project_creator_is_admin(self):
		# The member creates a project they are not a participant of: they still administer it.
		p3 = _project("TS Test 3", [self.admin])
		frappe.db.set_value("JH Project", p3, "created_by", self.member.user)
		frappe.set_user(self.member.user)
		self.assertEqual([p["project_id"] for p in timesheet._get_downloadable_projects(self.member.name)], [p3])
		team = timesheet.get_team_timesheet("2026-11", p3)
		self.assertEqual([r["emp_id"] for r in team["rows"]], [self.admin.name])
		# It is not on their own sheet (they are not on its Participant List) ...
		self.assertNotIn(p3, [r["project_id"] for r in timesheet.get_my_timesheet("2026-11")["rows"]])
		# ... and being admin of one project gives nothing on the others.
		with self.assertRaises(frappe.PermissionError):
			timesheet.download_timesheet("2026-11", self.p1)

	def test_project_details_come_from_jh_project(self):
		doc = frappe.get_doc("JH Timesheet Assignment", self.a1)
		self.assertEqual(doc.project_name, "TS Test 1")
		with self.assertRaises(frappe.LinkValidationError):
			self._assign(self.member, "PRJ-DOES-NOT-EXIST")

		# A project renamed after the assignment shows its new name and description.
		frappe.db.set_value("JH Project", self.p1, {"project_name": "Renamed", "project_description": "New text"})
		frappe.set_user(self.admin.user)
		row = next(r for r in timesheet.get_my_timesheet("2026-11")["rows"] if r["assignment"] == self.a1)
		self.assertEqual((row["project_name"], row["project_description"]), ("Renamed", "New text"))
		team = timesheet.get_team_timesheet("2026-11")
		self.assertEqual(team["projects"], [{"project_id": self.p1, "project_name": "Renamed"}])

	def test_assignment_with_hours_is_protected(self):
		frappe.set_user(self.admin.user)
		timesheet.save_my_timesheet("2026-11", [{"assignment": self.a1, "date": "2026-11-03", "hours": 1}])
		frappe.set_user("Administrator")
		with self.assertRaises(frappe.ValidationError):
			frappe.delete_doc("JH Timesheet Assignment", self.a1)
		p9 = _project("TS Test 9", [self.admin])
		frappe.delete_doc("JH Timesheet Assignment", _assignment(self.admin, p9))
		doc = frappe.get_doc("JH Timesheet Assignment", self.a1)
		doc.project_id = p9
		with self.assertRaisesRegex(frappe.ValidationError, "Hours are already logged"):
			doc.save()

	def test_assignments_follow_participants(self):
		self.assertTrue(all([self.a1, self.a2, self.b1]))
		# Only participants can be assigned by hand.
		outsider = _employees(3)[2]
		with self.assertRaisesRegex(frappe.ValidationError, "Participant List"):
			self._assign(outsider, self.p1)

		# Adding a participant assigns them; removing one without hours unassigns them.
		project = frappe.get_doc("JH Project", self.p2)
		project.append("participants", {"employee": self.member.name})
		project.save()
		self.assertTrue(_assignment(self.member, self.p2))
		project.set("participants", [row for row in project.participants if row.employee != self.member.name])
		project.save()
		self.assertFalse(_assignment(self.member, self.p2))

		# Removed after logging hours: the assignment stays, read only.
		frappe.set_user(self.member.user)
		timesheet.save_my_timesheet("2026-11", [{"assignment": self.b1, "date": "2026-11-03", "hours": 5}])
		frappe.set_user("Administrator")
		project = frappe.get_doc("JH Project", self.p1)
		project.set("participants", [row for row in project.participants if row.employee != self.member.name])
		project.save()
		self.assertTrue(frappe.db.exists("JH Timesheet Assignment", self.b1))
		frappe.set_user(self.member.user)
		row = next(r for r in timesheet.get_my_timesheet("2026-11")["rows"] if r["assignment"] == self.b1)
		self.assertFalse(row["active"])
		with self.assertRaisesRegex(frappe.PermissionError, "no longer on project"):
			timesheet.save_my_timesheet("2026-11", [{"assignment": self.b1, "date": "2026-11-04", "hours": 1}])
		# A month without hours on it doesn't list the old project at all.
		self.assertNotIn(self.b1, [r["assignment"] for r in timesheet.get_my_timesheet("2026-10")["rows"]])
		# The admin still sees those hours in the team view.
		frappe.set_user(self.admin.user)
		team = timesheet.get_team_timesheet("2026-11", self.p1)
		self.assertIn(self.b1, [r["assignment"] for r in team["rows"]])

	def test_project_delete(self):
		# Empty assignments go with the project; logged hours block the delete.
		self.assertIsNone(frappe.delete_doc("JH Project", _project("TS Test 3", [self.admin])))
		frappe.set_user(self.admin.user)
		timesheet.save_my_timesheet("2026-11", [{"assignment": self.a2, "date": "2026-11-03", "hours": 2}])
		frappe.set_user("Administrator")
		with self.assertRaisesRegex(frappe.ValidationError, "Time Sheet"):
			frappe.delete_doc("JH Project", self.p2)

	def test_team_view(self):
		frappe.set_user(self.admin.user)
		timesheet.save_my_timesheet("2026-11", [{"assignment": self.a2, "date": "2026-11-03", "hours": 8}])

		data = timesheet.get_team_timesheet("2026-11")
		# Admin of project 1 only: both employees on it, nothing from project 2.
		self.assertEqual({r["project_id"] for r in data["rows"]}, {self.p1})
		self.assertEqual({r["emp_id"] for r in data["rows"]}, {self.admin.name, self.member.name})
		self.assertTrue(all(not d["editable"] for d in data["days"]))

		missing = {r["emp_id"]: set(r["missing_days"]) for r in data["rows"]}
		# Hours on another project still count as a filled-in day; weekly offs are never missing,
		# but the 2nd and 4th Saturdays are working days.
		self.assertNotIn("2026-11-03", missing[self.admin.name])
		self.assertIn("2026-11-02", missing[self.admin.name])
		self.assertNotIn("2026-11-07", missing[self.admin.name])
		self.assertIn("2026-11-14", missing[self.admin.name])
		self.assertNotIn("2026-11-21", missing[self.admin.name])
		self.assertIn("2026-11-28", missing[self.admin.name])
		self.assertTrue(next(d for d in data["days"] if d["date"] == "2026-11-21")["off_day"])
		self.assertIn("2026-11-03", missing[self.member.name])
		self.assertEqual(data["summary"]["employees"], 2)
		self.assertEqual(data["summary"]["employees_with_missing_days"], 2)

		with self.assertRaises(frappe.PermissionError):
			timesheet.get_team_timesheet("2026-11", self.p2)
		frappe.set_user(self.member.user)
		with self.assertRaises(frappe.PermissionError):
			timesheet.get_team_timesheet("2026-11")

	def test_day_off(self):
		frappe.set_user(self.admin.user)
		timesheet.save_my_timesheet("2026-11", [{"assignment": self.a1, "date": "2026-11-04", "hours": 8}])

		# Hours and a day off on the same day are refused.
		with self.assertRaises(frappe.ValidationError):
			timesheet.save_my_timesheet("2026-11", leaves=[{"date": "2026-11-04", "leave_type": "Leave"}])
		# Weekly offs don't take leave; only "Leave" is a valid type (no Comp-off).
		with self.assertRaises(frappe.ValidationError):
			timesheet.save_my_timesheet("2026-11", leaves=[{"date": "2026-11-07", "leave_type": "Leave"}])
		for leave_type in ("Sick", "Comp-off"):
			with self.assertRaises(frappe.ValidationError):
				timesheet.save_my_timesheet("2026-11", leaves=[{"date": "2026-11-05", "leave_type": leave_type}])

		# A working Saturday (2nd) takes leave; a weekly off still takes hours if they worked.
		data = timesheet.save_my_timesheet(
			"2026-11",
			entries=[{"assignment": self.a1, "date": "2026-11-21", "hours": 4}],
			leaves=[{"date": "2026-11-14", "leave_type": "Leave"}],
		)
		self.assertEqual(data["leaves"], {"2026-11-14": "Leave"})
		self.assertEqual(data["rows"][0]["hours"].get("2026-11-21"), 4)

		# Clearing the hours and marking leave in one save works.
		data = timesheet.save_my_timesheet(
			"2026-11",
			entries=[{"assignment": self.a1, "date": "2026-11-04", "hours": ""}],
			leaves=[{"date": "2026-11-04", "leave_type": "Leave"}, {"date": "2026-11-14", "leave_type": ""}],
		)
		self.assertEqual(data["leaves"], {"2026-11-04": "Leave"})

		# Clearing the leave and logging hours again.
		data = timesheet.save_my_timesheet(
			"2026-11",
			entries=[{"assignment": self.a1, "date": "2026-11-04", "hours": 6}],
			leaves=[{"date": "2026-11-04", "leave_type": ""}],
		)
		self.assertEqual(data["leaves"], {})
		self.assertEqual(data["rows"][0]["hours"].get("2026-11-04"), 6)

		# Locked days stay locked for days off too.
		with self.assertRaises(frappe.ValidationError):
			timesheet.save_my_timesheet("2026-10", leaves=[{"date": "2026-10-28", "leave_type": "Leave"}])

	def test_holiday(self):
		frappe.set_user("Administrator")
		frappe.db.delete("JH Timesheet Holiday", {"holiday_date": "2026-11-18"})  # rolled back after the test
		frappe.get_doc({"doctype": "JH Timesheet Holiday", "holiday_date": "2026-11-18", "holiday_name": " Test Day "}).insert()
		with self.assertRaises(frappe.DuplicateEntryError):
			frappe.get_doc({"doctype": "JH Timesheet Holiday", "holiday_date": "2026-11-18", "holiday_name": "Other"}).insert()

		frappe.set_user(self.admin.user)
		# Shown with its name; hours are allowed (they worked), leave is not needed.
		data = timesheet.save_my_timesheet("2026-11", [{"assignment": self.a1, "date": "2026-11-18", "hours": 3}])
		self.assertEqual(next(d for d in data["days"] if d["date"] == "2026-11-18")["holiday"], "Test Day")
		self.assertIsNone(next(d for d in data["days"] if d["date"] == "2026-11-17")["holiday"])
		self.assertEqual(data["rows"][0]["hours"].get("2026-11-18"), 3)
		with self.assertRaises(frappe.ValidationError):
			timesheet.save_my_timesheet("2026-11", leaves=[{"date": "2026-11-18", "leave_type": "Leave"}])

		# Never a missing day in the team view.
		team = timesheet.get_team_timesheet("2026-11")
		row = next(r for r in team["rows"] if r["emp_id"] == self.member.name)
		self.assertNotIn("2026-11-18", row["missing_days"])
		self.assertIn("2026-11-17", row["missing_days"])

	def test_day_off_in_team_view_and_desk(self):
		frappe.set_user(self.admin.user)
		timesheet.save_my_timesheet("2026-11", leaves=[{"date": "2026-11-02", "leave_type": "Leave"}])
		data = timesheet.get_team_timesheet("2026-11")
		row = next(r for r in data["rows"] if r["emp_id"] == self.admin.name)
		self.assertEqual(row["leaves"], {"2026-11-02": "Leave"})
		self.assertNotIn("2026-11-02", row["missing_days"])

		# The Entry controller also refuses hours on a day off (e.g. from Desk).
		frappe.set_user("Administrator")
		with self.assertRaises(frappe.ValidationError):
			frappe.get_doc(
				{"doctype": "JH Timesheet Entry", "assignment": self.a1, "entry_date": "2026-11-02", "hours": 2}
			).insert()
