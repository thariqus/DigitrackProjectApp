# Copyright (c) 2026, Bytsolv and contributors
# For license information, please see license.txt

from collections import defaultdict

import frappe
from frappe import _
from frappe.model.document import Document
from frappe.utils import flt

from jh_digitrack.api.helpers.goal_access import (
	check_edit_lock,
	is_goal_admin,
	is_goal_employee,
	is_goal_manager,
)
from jh_digitrack.api.helpers.goal_achievement import achievement_pct, weighted_score

# Allowed rounding difference when comparing weightage totals.
TOLERANCE = 0.01


class JHGoalPlan(Document):
	def before_insert(self):
		self.check_can_create()

	def validate(self):
		check_edit_lock(self)
		self.validate_perspectives()
		self.validate_goal_perspectives()
		self.total_weightage = sum(flt(p.weightage) for p in self.perspectives)
		for field in ("employee_comment", "manager_comment"):
			if self.get(field):
				self.set(field, frappe.utils.sanitize_html(self.get(field), always_sanitize=True))

	def before_submit(self):
		self.validate_for_approval()
		self.status = "Approved"

	def validate_for_approval(self):
		"""Weightage rules from the goal sheet; checked before sending and on approval."""
		if not self.goals:
			frappe.throw(_("Add at least one goal."))
		if not (self.employee_comment or "").strip():
			frappe.throw(_("A comment is required before sending for approval."))
		if abs(self.total_weightage - 100) > TOLERANCE:
			frappe.throw(_("Perspective weightage must total 100%. It is now {0}%.").format(self.total_weightage))
		goal_totals = self.goal_weightage_by_perspective()
		for row in self.perspectives:
			goals_total = goal_totals.get(row.perspective, 0)
			if abs(goals_total - flt(row.weightage)) > TOLERANCE:
				frappe.throw(
					_("Goals under {0} total {1}%, but the perspective is {2}%.").format(
						frappe.bold(row.perspective), goals_total, flt(row.weightage)
					)
				)

	def add_quarter_goals(self, review):
		"""Goals added in an approved quarter join the yearly plan, tagged with that quarter.
		They take weightage 0 here: the approved perspective and goal weightage stay locked,
		and the goal counts in the quarter score with the weightage set in the quarter."""
		target_field = f"{review.quarter.lower()}_target"
		goals = {goal.name: goal for goal in self.goals}
		added = []
		for item in review.items:
			goal = goals.get(item.plan_item)
			if goal:
				if goal.added_in:
					# A goal added in an earlier quarter gets its target for this quarter.
					goal.set(target_field, flt(item.target))
					goal.yearly_target = sum(flt(goal.get(f"{q}_target")) for q in ("q1", "q2", "q3", "q4"))
				continue
			row = self.append("goals", {
				"perspective": item.perspective, "goal": item.goal, "description": item.description,
				"measure": item.measure, "direction": item.direction, "weightage": 0,
				"added_in": review.quarter, "yearly_target": flt(item.target), target_field: flt(item.target),
			})
			added.append((item, row))
		# Only this server path changes an approved plan's goals.
		self.flags.ignore_validate_update_after_submit = True
		self.flags.ignore_permissions = True
		self.save()
		self.flags.ignore_validate_update_after_submit = False
		for item, row in added:
			item.db_set("plan_item", row.name, update_modified=False)

	def update_achievement(self):
		"""Roll approved quarterly actuals up into the plan: sum of actuals vs yearly target."""
		actuals = self.approved_actuals_by_goal()
		perspective_scores = defaultdict(float)
		for goal in self.goals:
			has_actual = goal.name in actuals
			goal.actual_to_date = actuals.get(goal.name, 0)
			goal.achievement_pct = (
				achievement_pct(goal.direction, goal.yearly_target, goal.actual_to_date) if has_actual else 0
			)
			goal.weighted_score = weighted_score(goal.achievement_pct, goal.weightage)
			perspective_scores[goal.perspective] += goal.weighted_score
		for row in self.perspectives:
			row.weighted_score = flt(perspective_scores.get(row.perspective, 0), 2)
		self.yearly_score = flt(sum(perspective_scores.values()), 2)
		self.flags.ignore_permissions = True
		self.save()

	def check_can_create(self):
		if is_goal_admin():
			return
		if not (is_goal_employee(self) or is_goal_manager(self)):
			frappe.throw(_("You can create a goal plan only for yourself or your team."), frappe.PermissionError)
		settings = frappe.get_single("JH Goal Settings")
		if not settings.plan_window_open:
			frappe.throw(_("Yearly goal planning is not open."))
		if settings.open_year and str(self.year) != str(settings.open_year):
			frappe.throw(_("Goal plans can only be created for {0}.").format(settings.open_year))

	def validate_perspectives(self):
		seen = set()
		for row in self.perspectives:
			if row.perspective in seen:
				frappe.throw(_("Perspective {0} is listed twice.").format(frappe.bold(row.perspective)))
			seen.add(row.perspective)

	def validate_goal_perspectives(self):
		listed = {row.perspective for row in self.perspectives}
		for goal in self.goals:
			if goal.perspective not in listed:
				frappe.throw(
					_("Row {0}: add perspective {1} to the Perspectives table first.").format(
						goal.idx, frappe.bold(goal.perspective)
					)
				)

	def goal_weightage_by_perspective(self):
		totals = defaultdict(float)
		for goal in self.goals:
			totals[goal.perspective] += flt(goal.weightage)
		return totals

	def approved_actuals_by_goal(self):
		reviews = frappe.get_all(
			"JH Goal Quarterly Review", filters={"goal_plan": self.name, "docstatus": 1}, pluck="name"
		)
		if not reviews:
			return {}
		rows = frappe.get_all(
			"JH Goal Quarterly Review Item",
			filters={"parenttype": "JH Goal Quarterly Review", "parent": ["in", reviews]},
			fields=["plan_item", "actual"],
		)
		actuals = defaultdict(float)
		for row in rows:
			actuals[row.plan_item] += flt(row.actual)
		return actuals
