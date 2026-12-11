# Copyright (c) 2025, Bytsolv and contributors
# For license information, please see license.txt

import frappe
from frappe import _
from frappe.model.document import Document
from frappe.utils import cint, flt, getdate

QUARTERS = ("Q1", "Q2", "Q3", "Q4")
QUARTER_DATES = {"Q1": ("01-01", "03-31"), "Q2": ("04-01", "06-30"), "Q3": ("07-01", "09-30"), "Q4": ("10-01", "12-31")}


class PMSSettings(Document):
	def validate(self):
		self.validate_bell_curve_ratings()
		self.validate_min_max()
		GoalPeriod(self).validate()

	def validate_min_max(self):
		"""Min and Max value bound each goal's achievement %, so Min must be below Max."""
		low, high = flt(self.min_value), flt(self.max_value)
		if low < 0 or high < 0:
			frappe.throw(_("Min value and Max value cannot be negative."))
		if self.max_value and low >= high:
			frappe.throw(_("Min value ({0}) must be less than Max value ({1}).").format(low, high))

	def validate_bell_curve_ratings(self):
		# Empty table is allowed; the bell curve then shows only actual HR ratings
		if not self.bell_curve_ratings:
			return

		seen = set()
		total = 0
		for row in self.bell_curve_ratings:
			rating = cint(row.rating)
			if rating < 1 or rating > 5:
				frappe.throw(_("Bell Curve row {0}: Rating must be between 1 and 5").format(row.idx))
			if rating in seen:
				frappe.throw(_("Bell Curve row {0}: Rating {1} is duplicated").format(row.idx, rating))
			if flt(row.expected_percentage) < 0:
				frappe.throw(_("Bell Curve row {0}: Expected Percentage cannot be negative").format(row.idx))
			seen.add(rating)
			total += flt(row.expected_percentage)

		if flt(total, 2) != 100:
			frappe.throw(
				_("Bell Curve expected percentages must total 100 (currently {0})").format(flt(total, 2))
			)


class GoalPeriod:
	"""The goal year and quarter, and the switches that follow them.

	The rules run on every save (Admin Settings, Desk or API):
	- no year: no quarter, planning closed, no yearly appraisal;
	- a new year opens planning only: no quarter, planning open, yearly appraisal off,
	  and only after the previous year has all four quarters and its cycle is closed;
	- Q1 is opened in a later save, then quarters move forward one at a time;
	- the yearly appraisal can be on only in Q4, and turning it on closes planning;
	- the period table has a row for the open year and quarter, marked current.
	"""

	def __init__(self, settings):
		self.doc = settings
		self.before = settings.get_doc_before_save() or frappe._dict()

	def validate(self):
		self.normalise()
		if not self.doc.goal_open_year:
			self.check_no_year()
		else:
			self.check_year_format()
			if self.year_changed():
				self.start_new_year()
			else:
				self.check_quarter_step()
		self.check_yearly_appraisal()
		self.keep_open_year_rows()
		self.keep_reviewed_rows()
		self.sync_current_row()
		self.check_row_dates()
		self.check_row_order()

	def normalise(self):
		self.doc.goal_open_year = str(self.doc.goal_open_year or "").strip()
		self.doc.goal_open_quarter = self.doc.goal_open_quarter or ""
		if self.doc.goal_open_quarter not in ("", *QUARTERS):
			frappe.throw(_("Open Quarter must be Q1, Q2, Q3 or Q4."))

	def check_no_year(self):
		if self.doc.goal_open_quarter or cint(self.doc.goal_plan_window_open):
			frappe.throw(_("Choose the Goal Plan Open Year first."))

	def check_year_format(self):
		year = self.doc.goal_open_year
		if not (year.isdigit() and len(year) == 4):
			frappe.throw(_("Goal Plan Open Year must be a year, e.g. 2029."))

	def year_changed(self):
		return self.doc.goal_open_year != str(self.before.get("goal_open_year") or "").strip()

	def start_new_year(self):
		previous, year = str(self.before.get("goal_open_year") or "").strip(), self.doc.goal_open_year
		if previous:
			if int(year) < int(previous):
				frappe.throw(_("{0} is already open: you cannot go back to {1}.").format(previous, year))
			if int(year) != int(previous) + 1:
				frappe.throw(_("{0} is open: the next year to open is {1}.").format(previous, int(previous) + 1))
			missing = [q for q in QUARTERS if not self.has_row(previous, q)]
			if missing:
				frappe.throw(
					_("{0} is not complete: open {1} of {0} before opening {2}.").format(
						previous, ", ".join(missing), year
					)
				)
			if not self.cycle_closed(previous):
				frappe.throw(_("Close the {0} appraisal cycle before opening {1}.").format(previous, year))
		if self.doc.goal_open_quarter:
			frappe.throw(
				_("Open {0} with no quarter first, for yearly planning. Open Q1 in a later save.").format(year)
			)
		# A new year opens planning and starts with the yearly appraisal off.
		self.doc.goal_plan_window_open = 1
		self.doc.enable_yearly_appraisal = 0

	def check_quarter_step(self):
		before, now = self.before.get("goal_open_quarter") or "", self.doc.goal_open_quarter
		if before == now:
			return
		if not now:
			frappe.throw(_("{0} is already at {1}: the quarter cannot be cleared.").format(self.doc.goal_open_year, before))
		step = QUARTERS.index(now) - (QUARTERS.index(before) if before else -1)
		if step < 0:
			frappe.throw(_("{0} is already at {1}: a quarter cannot be reopened.").format(self.doc.goal_open_year, before))
		if step > 1:
			frappe.throw(_("Open {0} before {1}.").format(QUARTERS[QUARTERS.index(now) - 1], now))

	def check_yearly_appraisal(self):
		if not cint(self.doc.enable_yearly_appraisal):
			return
		quarter = self.doc.goal_open_quarter or self.current_row_quarter()
		if quarter != "Q4":
			frappe.throw(_("Yearly Appraisal can be enabled only when the open quarter is Q4."))
		if not cint(self.doc.goal_plan_window_open):
			return
		if cint(self.before.get("enable_yearly_appraisal")) and not cint(self.before.get("goal_plan_window_open")):
			frappe.throw(_("Yearly planning cannot be opened while the yearly appraisal is on."))
		# Starting the appraisal closes planning. Settings saved before this rule may have both on:
		# any save closes planning then, instead of refusing every save.
		self.doc.goal_plan_window_open = 0

	def keep_open_year_rows(self):
		"""Quarters already opened in the open year stay in the table."""
		year = self.doc.goal_open_year
		if not year or self.year_changed():
			return
		kept = {row.quaterly for row in self.doc.pms_settings_table}
		removed = [row.quaterly for row in self.before.get("pms_settings_table") or [] if row.year == year and row.quaterly not in kept]
		if removed:
			frappe.throw(_("{0} is in the open year and cannot be deleted.").format(", ".join(removed)))

	def keep_reviewed_rows(self):
		"""A quarter row cannot be deleted once employees have quarter reviews for it."""
		kept = {row.quaterly for row in self.doc.pms_settings_table}
		for row in self.before.get("pms_settings_table") or []:
			if row.quaterly in kept:
				continue
			quarter = (row.quaterly or "").split(" ")[-1]
			count = frappe.db.count(
				"JH Goal Quarterly Review", {"year": str(row.year), "quarter": quarter, "docstatus": ["<", 2]}
			)
			if count:
				frappe.throw(
					_("{0} has {1} quarter review(s) and cannot be deleted.").format(row.quaterly, count)
				)

	def check_row_order(self):
		"""In a year the quarters run in order, Q1 before Q2 and so on, and do not overlap."""
		by_year = {}
		for row in self.doc.pms_settings_table:
			quarter = (row.quaterly or "").split(" ")[-1]
			if quarter in QUARTERS and row.from_date and row.to_date:
				by_year.setdefault(str(row.year), []).append((QUARTERS.index(quarter), row))
		for rows in by_year.values():
			rows.sort(key=lambda pair: pair[0])
			for (_i, earlier), (_j, later) in zip(rows, rows[1:]):
				if getdate(later.from_date) <= getdate(earlier.to_date):
					frappe.throw(
						_("{0} must start after {1} ends ({2}).").format(
							later.quaterly, earlier.quaterly, frappe.format(earlier.to_date, "Date")
						)
					)

	def sync_current_row(self):
		year, quarter = self.doc.goal_open_year, self.doc.goal_open_quarter
		if not year:
			return
		if not quarter:
			# Planning only: no period is current until Q1 opens.
			for row in self.doc.pms_settings_table:
				row.is_current = 0
			return
		key = f"{year} {quarter}"
		if not self.has_row(year, quarter):
			start, end = QUARTER_DATES[quarter]
			self.doc.append(
				"pms_settings_table",
				{"year": year, "quaterly": key, "from_date": f"{year}-{start}", "to_date": f"{year}-{end}"},
			)
		for row in self.doc.pms_settings_table:
			row.is_current = 1 if row.quaterly == key else 0

	def check_row_dates(self):
		for row in self.doc.pms_settings_table:
			if not (row.from_date and row.to_date):
				continue
			start, end = getdate(row.from_date), getdate(row.to_date)
			if str(start.year) != str(row.year) or str(end.year) != str(row.year):
				frappe.throw(_("{0}: From and To must be in {1}.").format(row.quaterly, row.year))
			if start > end:
				frappe.throw(_("{0}: From must be on or before To.").format(row.quaterly))

	def has_row(self, year, quarter):
		return any(row.quaterly == f"{year} {quarter}" for row in self.doc.pms_settings_table)

	def cycle_closed(self, year):
		return any(cint(row.check_appraisal_cycle) for row in self.doc.pms_settings_table if str(row.year) == str(year))

	def current_row_quarter(self):
		row = next((row for row in self.doc.pms_settings_table if cint(row.is_current)), None)
		return (row.quaterly or "").split(" ")[-1] if row else ""
