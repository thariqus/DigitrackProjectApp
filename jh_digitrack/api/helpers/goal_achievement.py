"""Goal achievement maths for JH Goal Plan and JH Goal Quarterly Review."""

import frappe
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
	return cap_pct(_raw_pct(direction, flt(target), flt(actual), uom))


def _raw_pct(direction, target, actual, uom):
	if uom == "Text":
		return actual
	if direction == "D":
		if actual <= 0:
			return 100.0
		return round2(target / actual * 100)
	if target <= 0:
		return 0.0
	return round2(actual / target * 100)


def cap_pct(pct):
	"""Achievement is never below 0 and never above the Max value in PMS Settings
	(no upper cap when Max value is not set). So the score is capped too."""
	ceiling = max_pct()
	pct = max(flt(pct), 0.0)
	return min(pct, ceiling) if ceiling else pct


def max_pct():
	return flt(frappe.db.get_single_value("PMS Settings", "max_value", cache=True))


def year_value(uom, quarter_values):
	"""Percentages are averaged over the quarters; numbers are added up."""
	if not quarter_values:
		return 0.0
	total = sum(quarter_values)
	return round2(total / len(quarter_values)) if uom in AVERAGED_UOMS else round2(total)


def ytd(uom, direction, targets, actuals):
	"""Year to date over the quarters given: (target, actual, achievement %).
	Each is the sum of the quarters, or the average for Percentage and Text."""
	target, actual = year_value(uom, targets), year_value(uom, actuals)
	return target, actual, achievement_pct(direction, target, actual, uom)


def weighted_score(pct, weightage):
	return round2(flt(pct) * flt(weightage) / 100)


def round2(value):
	"""Every goal score is rounded once, to 2 decimals, half up (119.625 -> 119.63).
	The portal rounds the same way (components/goalplan/ytd.ts), so each screen shows the same value."""
	return flt(value, 2, rounding_method="Commercial Rounding")
