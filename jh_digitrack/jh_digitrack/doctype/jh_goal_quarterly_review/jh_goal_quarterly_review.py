# Copyright (c) 2026, Bytsolv and contributors
# For license information, please see license.txt

import frappe
from frappe import _
from frappe.model.document import Document
from frappe.utils import flt

from jh_digitrack.api.helpers.goal_access import check_edit_lock, is_goal_admin, is_goal_employee
from jh_digitrack.api.helpers.goal_achievement import achievement_pct, round2, weighted_score, ytd
from jh_digitrack.api.helpers.goal_plan_assessment import PlanAssessment
from jh_digitrack.api.helpers.goal_rules import check_goal_names, check_not_negative, clean_goal_text
from jh_digitrack.api.helpers.goal_settings import open_quarter, open_year


class JHGoalQuarterlyReview(Document):
	def before_insert(self):
		self.check_can_create()
		self.check_previous_quarter()

	def validate(self):
		check_edit_lock(self)
		plan = self.get_plan()
		if self.docstatus == 0:
			clean_goal_text(self.items)
		self.sync_items_from_plan(plan)
		if self.docstatus == 0:
			check_goal_names(self.items)
			check_not_negative(self.items, ("target", "actual"), {"target": _("the target"), "actual": _("the actual")})
		if any(flt(item.weightage) < 0 for item in self.items):
			frappe.throw(_("Weightage cannot be negative."))
		self.set_text_actuals()
		self.calculate()
		self.calculate_ytd(plan)
		for field in ("employee_comment", "manager_comment"):
			if self.get(field):
				self.set(field, frappe.utils.sanitize_html(self.get(field), always_sanitize=True))

	def before_submit(self):
		self.status = "Approved"

	def on_submit(self):
		plan = self.get_plan()
		plan.add_quarter_goals(self)
		plan.update_achievement()
		if self.quarter == "Q4":
			# The year is complete: hand it to the yearly evaluation (Yearly Submission).
			PlanAssessment(plan).sync()

	def on_cancel(self):
		self.get_plan().update_achievement()

	def get_plan(self):
		plan = frappe.get_doc("JH Goal Plan", self.goal_plan)
		if plan.docstatus != 1:
			frappe.throw(_("The yearly goal plan {0} must be approved first.").format(frappe.bold(plan.name)))
		return plan

	def sync_items_from_plan(self, plan):
		"""Plan goals keep their name, U/D, yearly target and quarter target from the approved plan.
		Each goal's weightage can change for the quarter, and goals can be added to it."""
		target_field = f"{(self.quarter or '').lower()}_target"
		goals = {goal.name: goal for goal in plan.goals}
		if not self.items:
			weightage = plan.starting_weightage(self.quarter)
			for goal in plan.goals:
				self.append("items", {"plan_item": goal.name, "weightage": weightage[goal.name], "actual": None})
		perspectives = {p.perspective for p in plan.perspectives}
		for item in self.items:
			if not item.plan_item:
				if item.perspective not in perspectives:
					frappe.throw(_("Row {0}: {1} is not a perspective in the yearly plan.").format(item.idx, item.perspective))
				continue
			goal = goals.get(item.plan_item)
			if not goal:
				frappe.throw(_("Row {0}: this goal is not in the yearly plan.").format(item.idx))
			item.perspective = goal.perspective
			item.goal = goal.goal
			item.description = goal.description
			item.measure = goal.measure
			item.uom = goal.uom
			item.direction = goal.direction
			item.yearly_target = goal.yearly_target
			# A goal added in an earlier quarter has no planned target; the employee sets it each quarter.
			if not goal.added_in:
				item.target = goal.get(target_field)

	def validate_for_approval(self):
		"""Perspective weightage is fixed by the plan; the quarter's goals must still add up to it."""
		self.check_period_open()
		if not (self.employee_comment or "").strip():
			frappe.throw(_("A comment is required before sending for approval."))
		for item in self.items:
			# Goals planned before UOM existed have none; only new goals must have it.
			if not item.plan_item and not item.uom:
				frappe.throw(_("Row {0}: choose a UOM for {1}.").format(item.idx, frappe.bold(item.goal)))
			if flt(item.weightage) <= 0:
				frappe.throw(_("Row {0}: give {1} a weightage of more than 0%.").format(item.idx, frappe.bold(item.goal)))
			# Text goals have no actual: the manager rates them on approval. 0 is a valid actual.
			if item.uom != "Text" and not (item.actual_entered or flt(item.actual)):
				frappe.throw(_("Row {0}: enter the actual for {1}.").format(item.idx, frappe.bold(item.goal)))
		plan = self.get_plan()
		totals = {}
		for item in self.items:
			totals[item.perspective] = totals.get(item.perspective, 0) + flt(item.weightage)
		for row in plan.perspectives:
			if abs(totals.get(row.perspective, 0) - flt(row.weightage)) > 0.01:
				frappe.throw(
					_("Goals under {0} total {1}%, but the perspective is {2}%.").format(
						frappe.bold(row.perspective), totals.get(row.perspective, 0), flt(row.weightage)
					)
				)

	def set_text_actuals(self):
		"""A Text goal is rated by the manager on approval; nobody else can set its actual."""
		ratings = self.flags.text_ratings or {}
		for item in self.items:
			if item.uom == "Text":
				item.target = 0
				item.actual = ratings.get(item.name, 0)

	def calculate(self):
		total = 0.0
		for item in self.items:
			item.achievement_pct = achievement_pct(item.direction, item.target, item.actual, item.uom)
			item.weighted_score = weighted_score(item.achievement_pct, item.weightage)
			total += item.weighted_score
		self.quarter_score = round2(total)

	def calculate_ytd(self, plan):
		"""This quarter plus the approved quarters before it. A Text goal counts this
		quarter only once the manager has rated it."""
		earlier = plan.approved_rows_by_goal(before=self.quarter)
		rated = self.flags.text_ratings is not None
		total = 0.0
		for item in self.items:
			rows = earlier.get(item.plan_item, []) if item.plan_item else []
			targets, actuals = [flt(r.target) for r in rows], [flt(r.actual) for r in rows]
			if item.uom != "Text" or rated:
				targets.append(flt(item.target))
				actuals.append(flt(item.actual))
			item.ytd_target, item.ytd_actual, item.ytd_pct = ytd(item.uom, item.direction, targets, actuals)
			total += weighted_score(item.ytd_pct, item.weightage)
		self.ytd_score = round2(total)

	def check_previous_quarter(self):
		if not self.get_plan().is_quarter_ready(self.quarter):
			frappe.throw(_("The quarter before {0} must be approved first.").format(self.quarter))

	def check_can_create(self):
		if is_goal_admin():
			return
		plan = frappe.get_doc("JH Goal Plan", self.goal_plan)
		if not is_goal_employee(plan):
			frappe.throw(_("Only {0} can create this review.").format(plan.employee_name), frappe.PermissionError)
		self.check_period_open(plan.year)

	def check_period_open(self, year=None):
		"""Only the open quarter of the open year takes new reviews and sends for approval."""
		year = str(year or self.year or self.get_plan().year)
		if self.quarter != open_quarter() or year != str(open_year() or ""):
			frappe.throw(_("{0} {1} is not open for review.").format(year, self.quarter))
