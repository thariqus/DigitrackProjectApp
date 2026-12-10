"""Row rules shared by JH Goal Plan and JH Goal Quarterly Review."""

from html import unescape

import frappe
from frappe import _
from frappe.utils import flt, strip_html

GOAL_TEXT_FIELDS = ("goal", "description", "measure")
GOAL_NAME_LENGTH = 140


def clean_goal_text(rows):
	"""Goal name, description and measure are plain text.

	Frappe escapes a value that looks like HTML when it saves it, so `&` came back as
	`&amp;`. The text is made plain here, before that runs: tags removed, entities
	decoded, spaces trimmed. With no `<` or `>` left, Frappe keeps it as typed."""
	for row in rows:
		for field in GOAL_TEXT_FIELDS:
			value = row.get(field)
			if isinstance(value, str):
				plain = unescape(strip_html(value)).replace("<", "").replace(">", "").strip()
				row.set(field, plain)


def check_goal_names(rows):
	"""Every goal has a name, no longer than the field, and no name is used twice."""
	seen = {}
	for row in rows:
		name = (row.get("goal") or "").strip()
		if not name:
			frappe.throw(_("Row {0}: enter the goal name.").format(row.idx))
		if len(name) > GOAL_NAME_LENGTH:
			frappe.throw(_("Row {0}: the goal name can have at most {1} characters.").format(row.idx, GOAL_NAME_LENGTH))
		key = name.casefold()
		if key in seen:
			frappe.throw(_("Row {0}: {1} is already in row {2}.").format(row.idx, frappe.bold(name), seen[key]))
		seen[key] = row.idx


def check_not_negative(rows, fields, labels):
	"""Targets and actuals are 0 or more."""
	for row in rows:
		for field in fields:
			if flt(row.get(field)) < 0:
				frappe.throw(
					_("Row {0}: {1} of {2} cannot be negative.").format(row.idx, labels[field], frappe.bold(row.get("goal")))
				)
