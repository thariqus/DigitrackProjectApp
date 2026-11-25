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
		self.get_plan().update_achievement()

	def on_cancel(self):
		self.get_plan().update_achievement()

	def get_plan(self):
		plan = frappe.get_doc("JH Goal Plan", self.goal_plan)
		if plan.docstatus != 1:
			frappe.throw(_("The yearly goal plan {0} must be approved first.").format(frappe.bold(plan.name)))
		return plan

	def sync_items_from_plan(self, plan):
		"""Goals, weightage and targets always come from the approved plan; only actuals are entered here."""
		target_field = f"{(self.quarter or '').lower()}_target"
		goals = {goal.name: goal for goal in plan.goals}
		if not self.items:
			for goal in plan.goals:
				self.append("items", {"plan_item": goal.name, "actual": None})
		for item in self.items:
			goal = goals.get(item.plan_item)
			if not goal:
				frappe.throw(_("Row {0}: this goal is not in the yearly plan.").format(item.idx))
			item.perspective = goal.perspective
			item.goal = goal.goal
			item.direction = goal.direction
			item.weightage = goal.weightage
			item.target = goal.get(target_field)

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
