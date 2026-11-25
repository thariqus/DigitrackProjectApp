"""Goal achievement maths for JH Goal Plan and JH Goal Quarterly Review."""

from frappe.utils import flt


def achievement_pct(direction, target, actual):
	"""Actual against target as a percentage.

	U: higher is better, actual / target.
	D: lower is better, target / actual. An actual of 0 is the best result,
	so it counts as 100% instead of dividing by zero.
	"""
	target, actual = flt(target), flt(actual)
	if direction == "D":
		if actual <= 0:
			return 100.0
		return flt(target / actual * 100, 2)
	if target <= 0:
		return 0.0
	return flt(actual / target * 100, 2)


def weighted_score(pct, weightage):
	return flt(flt(pct) * flt(weightage) / 100, 2)
