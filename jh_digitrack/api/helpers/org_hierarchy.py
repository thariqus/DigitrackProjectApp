"""Reporting hierarchy read from JH User Master.reporting_manager (synced from HRMS).

Seniority is measured as the number of reporting-manager hops from an employee up to the
top of their chain: the CEO is 0, their direct reports 1, and so on. A smaller number means
more senior. The chain data comes from HRMS, so it can be incomplete: an employee with no
manager and nobody reporting to them is "not placed" and has no rank.
"""

import frappe

USER_MASTER = "JH User Master"


class OrgHierarchy:
	"""Loads the manager map once per request and answers rank and chain questions."""

	def __init__(self):
		rows = frappe.get_all(
			USER_MASTER,
			fields=["name", "reporting_manager"],
			filters={"active": 1},
		)
		self.manager_of = {r.name: r.reporting_manager for r in rows if r.reporting_manager != r.name}
		self.has_reports = {m for m in self.manager_of.values() if m}

	def chain(self, employee: str) -> list[str]:
		"""Managers above an employee, nearest first. Stops at a loop or a missing record."""
		chain, seen = [], {employee}
		manager = self.manager_of.get(employee)
		while manager and manager not in seen:
			chain.append(manager)
			seen.add(manager)
			manager = self.manager_of.get(manager)
		return chain

	def is_placed(self, employee: str) -> bool:
		return bool(self.manager_of.get(employee)) or employee in self.has_reports

	def rank(self, employee: str) -> int | None:
		"""Hops to the top of the chain; None when the employee is not in the hierarchy."""
		return len(self.chain(employee)) if self.is_placed(employee) else None

	def sort_junior_first(self, employees: list[str]) -> list[str]:
		"""Most junior approver first, most senior last; unplaced ones keep their order at the end.

		The sort is stable, so two people at the same rank keep the order the user gave.
		A manager always ranks above everyone in their own team, so a chain is never inverted.
		"""
		placed = [e for e in employees if self.rank(e) is not None]
		unplaced = [e for e in employees if self.rank(e) is None]
		return sorted(placed, key=lambda e: -self.rank(e)) + unplaced
