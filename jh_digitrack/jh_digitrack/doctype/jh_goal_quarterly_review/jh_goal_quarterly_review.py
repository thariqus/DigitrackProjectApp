# Copyright (c) 2026, Bytsolv and contributors
# For license information, please see license.txt

import frappe
from frappe import _
from frappe.model.document import Document
from frappe.utils import flt

from jh_digitrack.api.helpers.goal_access import check_edit_lock, is_goal_admin, is_goal_employee
from jh_digitrack.api.helpers.goal_achievement import achievement_pct, weighted_score


class JHGoalQuarterlyReview(Document):
	def before_insert(self):
		self.check_can_create()

	def validate(self):
		check_edit_lock(self)
		plan = self.get_plan()
		self.sync_items_from_plan(plan)
		self.calculate()
		for field in ("employee_comment", "manager_comment"):
			if self.get(field):
				self.set(field, frappe.utils.sanitize_html(self.get(field), always_sanitize=True))

	def before_submit(self):
		self.status = "Approved"

	def on_submit(self):
		plan = self.get_plan()
		plan.add_quarter_goals(self)
		plan.update_achievement()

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
			for goal in plan.goals:
				self.append("items", {"plan_item": goal.name, "weightage": goal.weightage, "actual": None})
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
			item.direction = goal.direction
			item.yearly_target = goal.yearly_target
			# A goal added in an earlier quarter has no planned target; the employee sets it each quarter.
			if not goal.added_in:
				item.target = goal.get(target_field)

	def validate_for_approval(self):
		"""Perspective weightage is fixed by the plan; the quarter's goals must still add up to it."""
		if not (self.employee_comment or "").strip():
			frappe.throw(_("A comment is required before sending for approval."))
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

	def calculate(self):
		total = 0.0
		for item in self.items:
			item.achievement_pct = achievement_pct(item.direction, item.target, item.actual)
			item.weighted_score = weighted_score(item.achievement_pct, item.weightage)
			total += item.weighted_score
		self.quarter_score = flt(total, 2)

	def check_can_create(self):
		if is_goal_admin():
			return
		plan = frappe.get_doc("JH Goal Plan", self.goal_plan)
		if not is_goal_employee(plan):
			frappe.throw(_("Only {0} can create this review.").format(plan.employee_name), frappe.PermissionError)
		open_quarter = frappe.db.get_single_value("JH Goal Settings", "open_quarter")
		if self.quarter != open_quarter:
			frappe.throw(_("{0} is not open for review.").format(self.quarter))
