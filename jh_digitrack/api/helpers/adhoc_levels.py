"""Levels of an ad-hoc request: read them from the browser, and group approver rows by them.

A level holds one or more approvers and may have a name (for example the team). Every approver
row carries its level number and name, so the rows are the only record of the levels.
"""

import json
from itertools import groupby

import frappe
from frappe import _
from frappe.utils import cint, strip_html

MAX_LEVEL_NAME = 60


def parse_levels(value) -> list[dict]:
	"""[{name, approvers: [{employee, sign}]}] in order, checked."""
	if isinstance(value, str):
		try:
			value = json.loads(value)
		except ValueError:
			frappe.throw(_("The levels are not valid."))
	if not isinstance(value, list) or not value:
		frappe.throw(_("Add at least one approver."))
	return [_level(level, number) for number, level in enumerate(value, start=1)]


def _level(level, number: int) -> dict:
	members = level.get("approvers") if isinstance(level, dict) else None
	if not isinstance(members, list) or not all(isinstance(m, dict) and isinstance(m.get("employee"), str) for m in members):
		frappe.throw(_("The levels are not valid."))
	if not members:
		frappe.throw(_("Level {0} has no approvers. Add someone, or remove the level.").format(number))
	return {
		"name": clean_level_name(level.get("name")),
		"approvers": [{"employee": m["employee"], "sign": cint(m.get("sign"))} for m in members],
	}


def clean_level_name(name) -> str:
	name = strip_html(str(name or "")).strip()
	if len(name) > MAX_LEVEL_NAME:
		frappe.throw(_("A level name can have at most {0} characters.").format(MAX_LEVEL_NAME))
	return name


def in_order(rows) -> list:
	return sorted(rows, key=lambda r: (r.level, r.idx or 0))


def by_level(rows) -> list[list]:
	"""The rows of each level, first level first."""
	return [list(group) for _level, group in groupby(in_order(rows), key=lambda r: r.level)]


def level_label(row) -> str:
	"""'Level 2 (Finance)', or 'Level 2' without a name."""
	return f"Level {row.level} ({row.level_name})" if row.level_name else f"Level {row.level}"
