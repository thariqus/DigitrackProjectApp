"""Hand an approved year (Q4) over to the existing PMS yearly evaluation.

When Q4 is approved, the goal plan becomes a Goal Assessment in status
"Goal Submitted". It then shows in Yearly Submission and runs the old
evaluation chain (manager, functional, skip level, HR) unchanged.
"""

import frappe
from frappe import _
from frappe.utils import flt

# The evaluation has not started in these statuses, so the goals can still be refreshed.
REFRESHABLE_STATUSES = ("Goal Pending", "Goal Started", "Goal Submitted")


class PlanAssessment:
	def __init__(self, plan):
		self.plan = plan

	def sync(self):
		"""Create or refresh the Goal Assessment for this plan. Returns it, or None if skipped."""
		employee_code = self.employee_code()
		if not employee_code:
			frappe.msgprint(
				_("{0} is not in PMS Employees, so no yearly evaluation was created.").format(self.plan.employee_name),
				indicator="orange",
				alert=True,
			)
			return None

		doc = self.existing(employee_code)
		if doc and doc.status not in REFRESHABLE_STATUSES:
			return doc  # Evaluation already under way: never overwrite it.

		doc = doc or frappe.new_doc("Goal Assessment")
		doc.update(self.header(employee_code))
		doc.set("employee_goals", self.goal_rows())
		doc.save(ignore_permissions=True)
		return doc

	def header(self, employee_code):
		score = flt(self.plan.yearly_score, 2)
		return {
			"employee_code": employee_code,
			"employee_name": self.plan.employee_name,
			"year": str(self.plan.year),
			"status": "Goal Submitted",
			"manager": frappe.db.get_value("JH User Master", self.plan.reporting_manager, "email")
			or frappe.db.get_value("PMS Employees", employee_code, "manager_email"),
			"goal_plan": self.plan.name,
			"goal_plan_score": score,
			"total_score": score,
		}

	def goal_rows(self):
		return [
			{
				"goal_name": f"{goal.perspective}: {goal.goal}",
				"description": goal.description,
				"measurement_criteria": goal.measure,
				"uom": goal.uom or None,
				"upwarddownward": goal.direction,
				"weightage": flt(goal.weightage),
				# The year-to-date target after Q4: what the achievement % was measured against.
				"target": _number(goal.ytd_target or goal.yearly_target) if goal.uom != "Text" else "",
				"achievement_score": _number(goal.actual_to_date),
				"achieved_score": flt(goal.achievement_pct, 2),
			}
			for goal in self.plan.goals
		]

	def employee_code(self):
		code = frappe.db.get_value("JH User Master", self.plan.employee, "employee_code") or self.plan.employee
		return code if frappe.db.exists("PMS Employees", code) else None

	def existing(self, employee_code):
		name = frappe.db.get_value(
			"Goal Assessment", {"employee_code": employee_code, "year": str(self.plan.year)}, "name"
		)
		return frappe.get_doc("Goal Assessment", name) if name else None


def _number(value):
	"""Employee Goals keeps targets as text: drop a trailing .0."""
	value = flt(value, 2)
	return str(int(value)) if value == int(value) else str(value)
