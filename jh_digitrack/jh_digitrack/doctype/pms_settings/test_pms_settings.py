# Copyright (c) 2025, Bytsolv and Contributors
# See license.txt

from unittest.mock import patch

import frappe
from frappe.tests.utils import FrappeTestCase

from jh_digitrack.api.pms_admin_settings import save_pms_settings

QUARTER_DATES = {"Q1": ("01-01", "03-31"), "Q2": ("04-01", "06-30"), "Q3": ("07-01", "09-30"), "Q4": ("10-01", "12-31")}


def period_row(year, quarter, current=0, closed=0, remark=None):
	start, end = QUARTER_DATES[quarter]
	return {
		"year": year, "quaterly": f"{year} {quarter}", "from_date": f"{year}-{start}", "to_date": f"{year}-{end}",
		"is_current": current, "check_appraisal_cycle": closed, "remark": remark,
	}


class TestPMSSettings(FrappeTestCase):
	"""Goal period rules in PMS Settings (Admin Settings > Goal Plan). Each test starts from a
	state written straight to the database, so no rule runs while setting it up."""

	def set_state(self, year="", quarter="", planning=0, appraisal=0, rows=()):
		frappe.db.set_single_value(
			"PMS Settings",
			{
				"goal_open_year": year, "goal_open_quarter": quarter,
				"goal_plan_window_open": planning, "enable_yearly_appraisal": appraisal,
			},
		)
		frappe.db.delete("PMS Settings Table", {"parent": "PMS Settings"})
		for idx, row in enumerate(rows, 1):
			frappe.get_doc(
				{"doctype": "PMS Settings Table", "parent": "PMS Settings", "parenttype": "PMS Settings",
				 "parentfield": "pms_settings_table", "idx": idx, **row}
			).db_insert()
		frappe.clear_document_cache("PMS Settings", "PMS Settings")

	def year_at(self, year, quarter, closed=False, **kwargs):
		"""A year opened up to `quarter`, current on it."""
		upto = list(QUARTER_DATES).index(quarter) + 1 if quarter else 0
		rows = [period_row(year, q, current=q == quarter, closed=closed and q == quarter) for q in list(QUARTER_DATES)[:upto]]
		self.set_state(year, quarter, rows=rows, **kwargs)

	def save(self, **values):
		doc = frappe.get_single("PMS Settings")
		doc.update(values)
		doc.save(ignore_permissions=True)
		return frappe.get_single("PMS Settings")

	def current(self, doc):
		return [row.quaterly for row in doc.pms_settings_table if row.is_current]

	# A. No year chosen
	def test_quarter_needs_a_year(self):
		self.set_state()
		self.assertRaisesRegex(frappe.ValidationError, "Open Year first", self.save, goal_open_quarter="Q2")

	def test_planning_needs_a_year(self):
		self.set_state()
		self.assertRaisesRegex(frappe.ValidationError, "Open Year first", self.save, goal_plan_window_open=1)

	# B. Choosing the year
	def test_first_year_opens_planning_only(self):
		self.set_state()
		doc = self.save(goal_open_year="2027", goal_plan_window_open=0)
		self.assertEqual((doc.goal_open_quarter, doc.goal_plan_window_open), ("", 1))
		self.assertEqual(self.current(doc), [])

	def test_q1_opens_in_a_later_save(self):
		self.set_state()
		self.save(goal_open_year="2027")
		doc = self.save(goal_open_quarter="Q1")
		self.assertEqual(self.current(doc), ["2027 Q1"])
		row = doc.pms_settings_table[0]
		self.assertEqual((str(row.from_date), str(row.to_date)), ("2027-01-01", "2027-03-31"))

	def test_year_and_q1_cannot_open_together(self):
		self.set_state()
		for quarter in ("Q1", "Q2"):
			self.assertRaisesRegex(frappe.ValidationError, "with no quarter first", self.save, goal_open_year="2027", goal_open_quarter=quarter)

	def test_first_quarter_after_planning_is_q1(self):
		self.year_at("2027", "", planning=1)
		self.assertRaisesRegex(frappe.ValidationError, "Open Q1 before Q2", self.save, goal_open_quarter="Q2")

	def test_year_must_be_four_digits(self):
		self.set_state()
		self.assertRaisesRegex(frappe.ValidationError, "must be a year", self.save, goal_open_year="27")

	# C. Quarters
	def test_next_quarter_becomes_current(self):
		self.year_at("2027", "Q1", planning=1)
		doc = self.save(goal_open_quarter="Q2")
		self.assertEqual(self.current(doc), ["2027 Q2"])
		self.assertEqual(len(doc.pms_settings_table), 2)

	def test_quarter_cannot_be_skipped(self):
		self.year_at("2027", "Q1", planning=1)
		self.assertRaisesRegex(frappe.ValidationError, "Open Q2 before Q3", self.save, goal_open_quarter="Q3")

	def test_quarter_cannot_go_back(self):
		self.year_at("2027", "Q3", planning=1)
		self.assertRaisesRegex(frappe.ValidationError, "cannot be reopened", self.save, goal_open_quarter="Q1")

	def test_quarter_cannot_be_cleared(self):
		self.year_at("2027", "Q2", planning=1)
		self.assertRaisesRegex(frappe.ValidationError, "cannot be cleared", self.save, goal_open_quarter="")

	def test_row_dates_stay_in_their_year(self):
		self.year_at("2027", "Q1", planning=1)
		doc = frappe.get_single("PMS Settings")
		doc.pms_settings_table[0].to_date = "2028-01-15"
		self.assertRaisesRegex(frappe.ValidationError, "must be in 2027", doc.save, ignore_permissions=True)

	def test_open_year_row_cannot_be_deleted(self):
		self.year_at("2027", "Q3", planning=1)
		doc = frappe.get_single("PMS Settings")
		doc.pms_settings_table = [row for row in doc.pms_settings_table if row.quaterly != "2027 Q2"]
		self.assertRaisesRegex(frappe.ValidationError, "2027 Q2 is in the open year", doc.save, ignore_permissions=True)

	def test_current_flag_follows_open_quarter(self):
		self.year_at("2027", "Q2", planning=1)
		doc = frappe.get_single("PMS Settings")
		for row in doc.pms_settings_table:
			row.is_current = row.quaterly == "2027 Q1"
		doc.save(ignore_permissions=True)
		self.assertEqual(self.current(frappe.get_single("PMS Settings")), ["2027 Q2"])

	# D, E. Yearly appraisal and planning
	def test_appraisal_only_in_q4(self):
		self.year_at("2027", "Q2", planning=1)
		self.assertRaisesRegex(frappe.ValidationError, "only when the open quarter is Q4", self.save, enable_yearly_appraisal=1)

	def test_appraisal_in_q4_closes_planning(self):
		self.year_at("2027", "Q4", planning=1)
		doc = self.save(enable_yearly_appraisal=1)
		self.assertEqual((doc.enable_yearly_appraisal, doc.goal_plan_window_open), (1, 0))

	def test_planning_stays_closed_during_appraisal(self):
		self.year_at("2027", "Q4", planning=0, appraisal=1)
		self.assertRaisesRegex(frappe.ValidationError, "cannot be opened while", self.save, goal_plan_window_open=1)

	def test_planning_can_close_and_reopen_mid_year(self):
		self.year_at("2027", "Q2", planning=1)
		self.assertEqual(self.save(goal_plan_window_open=0).goal_plan_window_open, 0)
		self.assertEqual(self.save(goal_plan_window_open=1).goal_plan_window_open, 1)

	# F. Next year
	def test_next_year_needs_all_quarters(self):
		self.year_at("2027", "Q3", planning=1)
		self.assertRaisesRegex(frappe.ValidationError, "open Q4 of 2027", self.save, goal_open_year="2028")

	def test_next_year_needs_closed_cycle(self):
		self.year_at("2027", "Q4", appraisal=1)
		self.assertRaisesRegex(frappe.ValidationError, "Close the 2027 appraisal cycle", self.save, goal_open_year="2028")

	def test_next_year_resets_switches(self):
		self.year_at("2027", "Q4", closed=True, appraisal=1)
		doc = self.save(goal_open_year="2028", goal_open_quarter="")
		self.assertEqual((doc.goal_open_quarter, doc.goal_plan_window_open, doc.enable_yearly_appraisal), ("", 1, 0))
		self.assertEqual(self.current(doc), [])

	def test_cannot_go_back_a_year(self):
		self.year_at("2027", "Q1", planning=1)
		self.assertRaisesRegex(frappe.ValidationError, "cannot go back to 2026", self.save, goal_open_year="2026", goal_open_quarter="")

	# Admin Settings API
	def test_admin_save_keeps_closed_cycle(self):
		self.year_at("2027", "Q4", closed=True, appraisal=1)
		doc = frappe.get_single("PMS Settings")
		frappe.db.set_value("PMS Settings Table", doc.pms_settings_table[-1].name, "remark", "Closed\nBy: HR")
		frappe.clear_document_cache("PMS Settings", "PMS Settings")
		rows = [
			{"year": r.year, "quaterly": r.quaterly, "from": str(r.from_date), "to": str(r.to_date), "current": r.is_current}
			for r in frappe.get_single("PMS Settings").pms_settings_table
		]
		with patch.object(frappe.db, "commit"):  # keep the test inside its rollback
			save_pms_settings(rows=rows, min_no_of_goals=1, enable_yearly_appraisal=1, goal_open_year="2027", goal_open_quarter="Q4", goal_plan_window_open=0)
		q4 = next(r for r in frappe.get_single("PMS Settings").pms_settings_table if r.quaterly == "2027 Q4")
		self.assertEqual((q4.check_appraisal_cycle, q4.remark), (1, "Closed\nBy: HR"))

	# Default year of reports and yearly screens
	def test_reports_open_on_goal_plan_open_year(self):
		from jh_digitrack.api.goal_evaluation import _get_evaluation_period
		from jh_digitrack.api.pms_report import get_pms_years

		# An older row still marked current (e.g. edited in Desk) must not win over the open year.
		rows = [period_row("2026", "Q4", current=1), period_row("2027", "Q1"), period_row("2027", "Q2")]
		self.set_state("2027", "Q2", planning=1, rows=rows)
		year, quarterly, _years = get_pms_years()
		self.assertEqual((year, quarterly), ("2027", "2027 Q2"))
		assessment_year, period, _enabled = _get_evaluation_period(None)
		self.assertEqual(assessment_year, "2027")
		self.assertEqual((str(period.from_date), str(period.to_date)), ("2027-01-01", "2027-06-30"))

	def test_asked_year_wins_and_gets_its_own_dates(self):
		from jh_digitrack.api.goal_evaluation import _get_evaluation_period

		self.set_state("2028", "Q1", planning=1, rows=[period_row("2027", q) for q in QUARTER_DATES] + [period_row("2028", "Q1", current=1)])
		assessment_year, period, _enabled = _get_evaluation_period("2027")
		self.assertEqual((assessment_year, str(period.from_date), str(period.to_date)), ("2027", "2027-01-01", "2027-12-31"))

	def test_without_open_year_the_current_row_is_used(self):
		from jh_digitrack.api.helpers.goal_settings import default_year

		self.set_state(rows=[period_row("2020", "Q3", current=1)])
		self.assertEqual(default_year(), "2020")
