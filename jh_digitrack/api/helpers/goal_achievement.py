"""Goal achievement maths for JH Goal Plan and JH Goal Quarterly Review."""

from frappe.utils import flt

# A Text goal is rated as a percentage.
AVERAGED_UOMS = ("Percentage", "Text")


def achievement_pct(direction, target, actual, uom=None):
	"""Actual against target as a percentage.

	U: higher is better, actual / target.
	D: lower is better, target / actual. An actual of 0 is the best result,
	so it counts as 100% instead of dividing by zero.
	Text: no target; the actual is the percentage the manager gave.
	"""
	target, actual = flt(target), flt(actual)
	if uom == "Text":
		return actual
	if direction == "D":
		if actual <= 0:
			return 100.0
		return flt(target / actual * 100, 2)
	if target <= 0:
		return 0.0
	return flt(actual / target * 100, 2)


def year_value(uom, quarter_values):
	"""Percentages are averaged over the quarters; numbers are added up."""
	if not quarter_values:
		return 0.0
	total = sum(quarter_values)
	return flt(total / len(quarter_values), 2) if uom in AVERAGED_UOMS else total


def ytd(uom, direction, targets, actuals):
	"""Year to date over the quarters given: (target, actual, achievement %).
	Each is the sum of the quarters, or the average for Percentage and Text."""
	target, actual = year_value(uom, targets), year_value(uom, actuals)
	return target, actual, achievement_pct(direction, target, actual, uom)


def weighted_score(pct, weightage):
	return flt(flt(pct) * flt(weightage) / 100, 2)
