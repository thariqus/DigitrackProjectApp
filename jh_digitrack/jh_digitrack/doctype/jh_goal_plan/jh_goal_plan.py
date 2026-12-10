# Copyright (c) 2026, Bytsolv and contributors
# For license information, please see license.txt

from collections import defaultdict

import frappe
from frappe import _
from frappe.model.document import Document
from frappe.utils import flt, get_datetime, now_datetime

from jh_digitrack.api.helpers.goal_access import (
	check_edit_lock,
	is_goal_admin,
	is_goal_employee,
	is_goal_manager,
)
from jh_digitrack.api.helpers.goal_achievement import round2, weighted_score, year_value, ytd
from jh_digitrack.api.helpers.goal_rules import check_goal_names, check_not_negative, clean_goal_text
from jh_digitrack.api.helpers.goal_settings import goal_settings

# Allowed rounding difference when comparing weightage totals.
TOLERANCE = 0.01
QUARTERS = ("Q1", "Q2", "Q3", "Q4")
TARGET_FIELDS = ("yearly_target", "q1_target", "q2_target", "q3_target", "q4_target")
TARGET_LABELS = {
	"yearly_target": _("the yearly target"), "q1_target": _("the Q1 target"), "q2_target": _("the Q2 target"),
	"q3_target": _("the Q3 target"), "q4_target": _("the Q4 target"),
}


class JHGoalPlan(Document):
	def before_insert(self):
		self.check_can_create()

	def validate(self):
		check_edit_lock(self)
		if self.docstatus == 0:
			clean_goal_text(self.goals)
			check_goal_names(self.goals)
			check_not_negative(self.goals, TARGET_FIELDS, TARGET_LABELS)
			self.clear_text_targets()
			self.set_perspectives_from_goals()
		self.total_weightage = flt(sum(flt(p.weightage) for p in self.perspectives), 2)
		if self.docstatus == 0:
			self.validate_weightage_limits()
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
			frappe.throw(_("Goal weightage must total 100%. It is now {0}%.").format(self.total_weightage))
		for goal in self.goals:
			if not goal.uom:
				frappe.throw(_("Row {0}: choose a UOM for {1}.").format(goal.idx, frappe.bold(goal.goal)))
			if flt(goal.weightage) <= 0:
				frappe.throw(_("Row {0}: give {1} a weightage of more than 0%.").format(goal.idx, frappe.bold(goal.goal)))
			if goal.uom == "Text":
				continue
			if abs(self.quarters_target(goal) - flt(goal.yearly_target)) > TOLERANCE:
				rule = _("the average") if goal.uom == "Percentage" else _("the total")
				frappe.throw(
					_("Row {0}: the yearly target of {1} must be {2} of its quarter targets.").format(
						goal.idx, frappe.bold(goal.goal), rule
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
					goal.yearly_target = self.quarters_target(goal, until=review.quarter)
				continue
			row = self.append("goals", {
				"perspective": item.perspective, "goal": item.goal, "description": item.description,
				"measure": item.measure, "uom": item.uom, "direction": item.direction, "weightage": 0,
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

	def revise_weightage(self, weightage, reason):
		"""Admin only, e.g. after a role change: new goal weightage for an approved plan.
		Perspective weightage follows the goals. Approved quarters keep theirs; the next
		quarter starts from the new weightage."""
		if self.docstatus != 1:
			frappe.throw(_("Only an approved plan can be revised. Edit the draft instead."))
		pending = frappe.db.get_value(
			"JH Goal Quarterly Review", {"goal_plan": self.name, "status": "Pending Approval", "docstatus": 0}, "quarter"
		)
		if pending:
			frappe.throw(_("{0} is waiting for approval. Approve or reject it first.").format(pending))
		for goal in self.goals:
			if goal.name not in weightage or flt(weightage[goal.name]) < 0:
				frappe.throw(_("Give a weightage of 0 or more for {0}.").format(frappe.bold(goal.goal)))
			goal.weightage = flt(weightage[goal.name])
		totals = self.goal_weightage_by_perspective()
		if abs(sum(totals.values()) - 100) > TOLERANCE:
			frappe.throw(_("Goal weightage must total 100%. It is now {0}%.").format(flt(sum(totals.values()), 2)))
		# Rows are updated in place: the plan is submitted, so they are not replaced.
		for row in self.perspectives:
			row.weightage = flt(totals.get(row.perspective, 0), 2)
		self.weightage_revised_on = now_datetime()
		self.weightage_revised_by = frappe.session.user
		self.weightage_revision_note = reason
		self.flags.ignore_validate_update_after_submit = True
		self.flags.ignore_permissions = True
		self.save()
		self.reset_open_quarter_weightage()
		self.update_achievement()

	def reset_open_quarter_weightage(self):
		"""A quarter being filled in (draft or rejected) takes the revised weightage."""
		weightage = {goal.name: flt(goal.weightage) for goal in self.goals}
		for name in frappe.get_all(
			"JH Goal Quarterly Review", filters={"goal_plan": self.name, "docstatus": 0}, pluck="name"
		):
			review = frappe.get_doc("JH Goal Quarterly Review", name)
			for item in review.items:
				if item.plan_item in weightage:
					item.weightage = weightage[item.plan_item]
			review.save(ignore_permissions=True)

	def update_achievement(self):
		"""Roll approved quarters up into the plan, year to date: the actuals against the
		targets of the same quarters. After Q4 the YTD target is the yearly target."""
		rows = self.approved_rows_by_goal()
		perspective_scores = defaultdict(float)
		for goal in self.goals:
			quarters = rows.get(goal.name, [])
			goal.ytd_target, goal.actual_to_date, goal.achievement_pct = (
				ytd(goal.uom, goal.direction, [r.target for r in quarters], [r.actual for r in quarters])
				if quarters else (0, 0, 0)
			)
			goal.weighted_score = weighted_score(goal.achievement_pct, goal.weightage)
			perspective_scores[goal.perspective] += goal.weighted_score
		for row in self.perspectives:
			row.weighted_score = round2(perspective_scores.get(row.perspective, 0))
		self.yearly_score = self.latest_ytd_score()
		self.flags.ignore_permissions = True
		self.save()

	def latest_ytd_score(self):
		"""The year-to-date score is the one the last approved quarter shows, so the yearly
		screens and the quarter screens give the same number."""
		reviews = frappe.get_all(
			"JH Goal Quarterly Review",
			filters={"goal_plan": self.name, "docstatus": 1},
			fields=["quarter", "ytd_score"],
		)
		latest = max(reviews, key=lambda r: QUARTERS.index(r.quarter), default=None)
		return round2(latest.ytd_score) if latest else 0

	def check_can_create(self):
		if is_goal_admin():
			return
		if not (is_goal_employee(self) or is_goal_manager(self)):
			frappe.throw(_("You can create a goal plan only for yourself or your team."), frappe.PermissionError)
		settings = goal_settings()
		if not settings.plan_window_open:
			frappe.throw(_("Yearly goal planning is not open."))
		if settings.open_year and str(self.year) != str(settings.open_year):
			frappe.throw(_("Goal plans can only be created for {0}.").format(settings.open_year))

	def validate_weightage_limits(self):
		"""A draft may be below 100% but never above it."""
		if any(flt(row.weightage) < 0 for row in [*self.perspectives, *self.goals]):
			frappe.throw(_("Weightage cannot be negative."))
		if self.total_weightage - 100 > TOLERANCE:
			frappe.throw(_("Goal weightage cannot be more than 100%. It is now {0}%.").format(self.total_weightage))

	def previous_review(self, quarter):
		"""The approved review of the quarter just before this one."""
		index = QUARTERS.index(quarter)
		if index == 0:
			return None
		return frappe.db.get_value(
			"JH Goal Quarterly Review",
			{"goal_plan": self.name, "quarter": QUARTERS[index - 1], "docstatus": 1},
		)

	def is_quarter_ready(self, quarter):
		return quarter == "Q1" or bool(self.previous_review(quarter))

	def starting_weightage(self, quarter):
		"""{goal row: weightage} a quarter starts with: what was approved in the quarter before,
		and the yearly plan's own for Q1."""
		previous = self.previous_review(quarter)
		if not previous or self.revised_since(previous):
			return {goal.name: flt(goal.weightage) for goal in self.goals}
		approved = frappe.get_all(
			"JH Goal Quarterly Review Item",
			filters={"parenttype": "JH Goal Quarterly Review", "parent": previous},
			fields=["plan_item", "weightage"],
		)
		weightage = {row.plan_item: flt(row.weightage) for row in approved}
		return {goal.name: weightage.get(goal.name, 0) for goal in self.goals}

	def revised_since(self, review):
		"""Whether an admin revised the weightage after this review was approved."""
		if not self.weightage_revised_on:
			return False
		approved_on = frappe.db.get_value("JH Goal Quarterly Review", review, "approved_on")
		return not approved_on or get_datetime(self.weightage_revised_on) > get_datetime(approved_on)

	def quarters_target(self, goal, until="Q4"):
		"""The year's target from the quarters: the average for Percentage, the sum otherwise.
		A goal added in a quarter counts from that quarter up to `until`."""
		first = QUARTERS.index(goal.added_in) if goal.added_in else 0
		quarters = QUARTERS[first : QUARTERS.index(until) + 1]
		return year_value(goal.uom, [flt(goal.get(f"{q.lower()}_target")) for q in quarters])

	def clear_text_targets(self):
		"""A Text goal has no target, as in the existing PMS goals."""
		for goal in self.goals:
			if goal.uom == "Text":
				goal.update({f: 0 for f in ("yearly_target", "q1_target", "q2_target", "q3_target", "q4_target")})

	def set_perspectives_from_goals(self):
		"""A perspective's weightage is the total of its goals; it is never entered."""
		totals = self.goal_weightage_by_perspective()
		names = frappe.get_all(
			"JH Goal Perspective", filters={"name": ["in", list(totals) or [""]]},
			order_by="sequence asc, name asc", pluck="name",
		)
		self.set("perspectives", [{"perspective": name, "weightage": flt(totals[name], 2)} for name in names])

	def goal_weightage_by_perspective(self):
		totals = defaultdict(float)
		for goal in self.goals:
			totals[goal.perspective] += flt(goal.weightage)
		return totals

	def approved_rows_by_goal(self, before=None):
		"""{plan goal row: [quarter rows]} from the approved quarters, oldest first;
		only the quarters before `before` when it is given."""
		quarters = QUARTERS[: QUARTERS.index(before)] if before else QUARTERS
		if not quarters:
			return {}
		rows = frappe.db.sql(
			"""
			select item.plan_item, review.quarter, item.target, item.actual
			from `tabJH Goal Quarterly Review Item` item
			join `tabJH Goal Quarterly Review` review on review.name = item.parent
			where review.goal_plan = %s and review.docstatus = 1 and review.quarter in %s
			order by review.quarter
			""",
			(self.name, quarters),
			as_dict=True,
		)
		by_goal = defaultdict(list)
		for row in rows:
			by_goal[row.plan_item].append(row)
		return by_goal
