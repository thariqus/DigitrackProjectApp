"""Timesheet: employees log daily hours against the projects they are assigned to.

Data model
- JH Timesheet Assignment: one employee on one JH Project (+ "Admin" tick, set by the System Manager).
  Assignments follow the project's Participant List (sync_project_assignments): a new participant gets
  one, a removed participant loses it, or keeps it read-only if hours are already logged.
  Project names and descriptions are read live from JH Project, so a renamed project shows its new name.
- JH Timesheet Entry: hours for one assignment on one date.
- JH Timesheet Leave: a full day of leave on a working day, marked by the employee.
  It explains an empty day; approval and balances stay in HRMS.

Weekly off: every Sunday plus the 1st and 3rd Saturday of the month.
Public holidays: JH Timesheet Holiday (date + name), added by the System Manager.
Hours can still be logged on both; they never count as a missing day and don't take leave.

Edit window (enforced here, not in the Entry controller, so Desk corrections stay possible):
- current month: every day up to and including today
- previous month: every day, until the EDIT_GRACE_DAY-th of the current month (inclusive)
- future days and anything older: view only

Team view and download: an assignment's "Admin" tick lets that employee see (read only)
and download every employee's hours on that project. System Managers see every project.
"""

import calendar
import io
import json
from collections import defaultdict
from datetime import date

import frappe
from frappe import _
from frappe.utils import add_months, cint, flt, get_first_day, get_last_day, getdate, nowdate, sanitize_html
from openpyxl import Workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter

from jh_digitrack.jh_digitrack.doctype.jh_timesheet_entry.jh_timesheet_entry import MAX_HOURS_PER_DAY

ASSIGNMENT = "JH Timesheet Assignment"
ENTRY = "JH Timesheet Entry"
LEAVE = "JH Timesheet Leave"
HOLIDAY = "JH Timesheet Holiday"
PROJECT = "JH Project"
PARTICIPANT = "JH Project Participant"

# Day-off types an employee can mark, and their short code in the grid and the Excel.
LEAVE_TYPES = ("Leave",)
LEAVE_CODES = {"Leave": "L"}

# Last day of a month on which the previous month's hours can still be edited.
EDIT_GRACE_DAY = 7

# Saturdays of the month (1st, 2nd, ...) that are a weekly off; every Sunday is off too.
OFF_SATURDAYS = (1, 3)


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------


def _today() -> date:
	return getdate(nowdate())


def _parse_month(month: str | None) -> date:
	"""'YYYY-MM' -> first day of that month (defaults to the current month)."""
	if not month:
		return get_first_day(_today())
	try:
		year, mon = (cint(part) for part in str(month).split("-")[:2])
		return date(year, mon, 1)
	except (ValueError, TypeError):
		frappe.throw(_("Month {0} is not valid. Use YYYY-MM.").format(month))


def _month_days(month_start: date) -> list[date]:
	last = get_last_day(month_start)
	return [date(month_start.year, month_start.month, d) for d in range(1, last.day + 1)]


def is_off_day(d: date) -> bool:
	"""Weekly off: every Sunday and the 1st/3rd Saturday. Shaded, never flagged as missing."""
	if d.weekday() == 6:
		return True
	return d.weekday() == 5 and (d.day - 1) // 7 + 1 in OFF_SATURDAYS


def _get_holidays(month_start: date) -> dict[str, str]:
	"""{'YYYY-MM-DD': holiday name} for the given month."""
	rows = frappe.db.get_all(
		HOLIDAY,
		filters={"holiday_date": ["between", [month_start, get_last_day(month_start)]]},
		fields=["holiday_date", "holiday_name"],
	)
	return {str(r.holiday_date): r.holiday_name for r in rows}


def _day_info(d: date, editable: bool, holidays: dict[str, str]) -> dict:
	return {
		"date": str(d),
		"day": d.day,
		"label": f"{d.day}-{calendar.month_abbr[d.month]}",
		"weekday": calendar.day_abbr[d.weekday()],
		"off_day": is_off_day(d),
		"holiday": holidays.get(str(d)),
		"editable": editable,
	}


def is_date_editable(entry_date: date, today: date | None = None) -> bool:
	today = today or _today()
	entry_date = getdate(entry_date)
	if entry_date > today:
		return False
	current_month = get_first_day(today)
	if get_first_day(entry_date) == current_month:
		return True
	previous_month = add_months(current_month, -1)
	return get_first_day(entry_date) == previous_month and today.day <= EDIT_GRACE_DAY


def _is_system_manager() -> bool:
	return "System Manager" in frappe.get_roles()


def _get_current_employee() -> dict | None:
	"""JH User Master record of the logged-in user (its name is the employee code)."""
	user = frappe.session.user
	for filters in ({"user": user}, {"email": user}):
		employee = frappe.db.get_value("JH User Master", filters, ["name", "full_name"], as_dict=True)
		if employee:
			return {"emp_id": employee.name, "employee_name": employee.full_name}
	return None


def _with_project_details(assignments: list) -> list:
	"""Fill each row's project_name / project_description from JH Project, which owns them.

	The copies on the assignment are fetched when it is saved and go stale if the project
	is renamed later; this keeps the grid and the Excel on the current values.
	"""
	project_ids = {a.project_id for a in assignments}
	if not project_ids:
		return assignments
	projects = {
		p.name: p
		for p in frappe.db.get_all(
			PROJECT,
			filters={"name": ["in", list(project_ids)]},
			fields=["name", "project_name", "project_description"],
		)
	}
	for a in assignments:
		project = projects.get(a.project_id)
		if project:
			a.project_name = project.project_name
			a.project_description = project.project_description
	return assignments


def project_participants(project_id: str) -> set[str]:
	"""Emp IDs on the project's Participant List."""
	return set(
		frappe.get_all(
			PARTICIPANT,
			filters={"parenttype": PROJECT, "parentfield": "participants", "parent": project_id},
			pluck="employee",
		)
	)


def _active_assignments(assignments: list) -> set[str]:
	"""Names of the assignments whose employee is still on the project's Participant List."""
	project_ids = list({a.project_id for a in assignments})
	if not project_ids:
		return set()
	on_project = {
		(r.parent, r.employee)
		for r in frappe.get_all(
			PARTICIPANT,
			filters={"parenttype": PROJECT, "parentfield": "participants", "parent": ["in", project_ids]},
			fields=["parent", "employee"],
		)
	}
	return {a.name for a in assignments if (a.project_id, a.emp_id) in on_project}


def sync_project_assignments(doc, method=None):
	"""JH Project on_update: make timesheet assignments follow the Participant List.

	New participants get an assignment. Removed participants lose theirs unless hours are
	logged on it; then it stays (read only for them) so the hours keep their history.
	The stored project name/description copies are refreshed too.
	"""
	participants = {row.employee for row in doc.get("participants") or [] if row.employee}
	existing = {
		a.emp_id: a.name
		for a in frappe.get_all(ASSIGNMENT, filters={"project_id": doc.name}, fields=["name", "emp_id"])
	}
	for emp_id in sorted(participants - set(existing)):
		frappe.get_doc({"doctype": ASSIGNMENT, "project_id": doc.name, "emp_id": emp_id}).insert(
			ignore_permissions=True  # a consequence of the project edit, made by whoever may edit the project
		)
	for emp_id, name in existing.items():
		if emp_id not in participants and not frappe.db.exists(ENTRY, {"assignment": name}):
			frappe.delete_doc(ASSIGNMENT, name, ignore_permissions=True)
	description = doc.project_description
	frappe.db.set_value(
		ASSIGNMENT,
		{"project_id": doc.name},
		{
			"project_name": doc.project_name,
			"project_description": sanitize_html(description, always_sanitize=True) if description else None,
		},
		update_modified=False,
	)


def remove_project_assignments(doc, method=None):
	"""JH Project on_trash: drop its empty assignments; a project with logged hours can't be deleted."""
	if frappe.db.exists(ENTRY, {"project_id": doc.name}):
		frappe.throw(_("Hours are logged against this Project in the Time Sheet, so it cannot be deleted."))
	for name in frappe.get_all(ASSIGNMENT, filters={"project_id": doc.name}, pluck="name"):
		frappe.delete_doc(ASSIGNMENT, name, ignore_permissions=True)


def _get_downloadable_projects(emp_id: str | None) -> list[dict]:
	"""Projects whose team timesheet the user may see and download.

	System Manager: every project with an assignment. Others: projects they created
	(a JH Project's creator is always its admin) plus those where their assignment has the Admin tick.
	"""
	if _is_system_manager():
		project_ids = set(frappe.get_all(ASSIGNMENT, pluck="project_id", distinct=True))
	else:
		project_ids = set(frappe.get_all(PROJECT, filters={"created_by": frappe.session.user}, pluck="name"))
		if emp_id:
			project_ids |= set(
				frappe.get_all(ASSIGNMENT, filters={"emp_id": emp_id, "is_admin": 1}, pluck="project_id")
			)
	if not project_ids:
		return []
	projects = frappe.get_all(PROJECT, filters={"name": ["in", list(project_ids)]}, fields=["name", "project_name"])
	projects.sort(key=lambda p: (p.project_name or "").lower())
	return [{"project_id": p.name, "project_name": p.project_name} for p in projects]


def _get_hours(assignments: list[str], month_start: date) -> dict[str, dict[str, float]]:
	"""{assignment: {'YYYY-MM-DD': hours}} for the given month."""
	hours = defaultdict(dict)
	if not assignments:
		return hours
	entries = frappe.db.get_all(
		ENTRY,
		filters={
			"assignment": ["in", assignments],
			"entry_date": ["between", [month_start, get_last_day(month_start)]],
		},
		fields=["assignment", "entry_date", "hours"],
	)
	for entry in entries:
		hours[entry.assignment][str(entry.entry_date)] = flt(entry.hours, 2)
	return hours


def _get_leaves(emp_ids: set[str] | list[str], month_start: date) -> dict[str, dict[str, str]]:
	"""{emp_id: {'YYYY-MM-DD': 'Leave'}} for the given month."""
	leaves = defaultdict(dict)
	if not emp_ids:
		return leaves
	rows = frappe.db.get_all(
		LEAVE,
		filters={"emp_id": ["in", list(emp_ids)], "leave_date": ["between", [month_start, get_last_day(month_start)]]},
		fields=["emp_id", "leave_date", "leave_type"],
	)
	for row in rows:
		leaves[row.emp_id][str(row.leave_date)] = row.leave_type
	return leaves


def _parse_list(value, label: str) -> list:
	if value in (None, ""):
		return []
	if isinstance(value, str):
		value = json.loads(value)
	if not isinstance(value, list):
		frappe.throw(_("{0} must be a list.").format(label))
	return value


def _editable_date(value, today: date) -> date:
	"""Parse a date from the client and make sure the employee may still change it."""
	try:
		day = getdate(value)
	except Exception:
		frappe.throw(_("Date {0} is not valid.").format(value))
	if day > today:
		frappe.throw(_("{0} is in the future and cannot be filled in yet.").format(day.strftime("%d-%b-%Y")))
	if not is_date_editable(day, today):
		frappe.throw(_("{0} is locked and can no longer be edited.").format(day.strftime("%d-%b-%Y")))
	return day


# ---------------------------------------------------------------------------
# Employee view
# ---------------------------------------------------------------------------


@frappe.whitelist(methods=["GET"])
def get_my_timesheet(month: str | None = None):
	"""The logged-in employee's projects and daily hours for one month."""
	today = _today()
	month_start = _parse_month(month)
	if month_start > get_first_day(today):
		frappe.throw(_("Timesheets for future months are not open yet."))

	employee = _get_current_employee()
	assignments = []
	if employee:
		assignments = _with_project_details(
			frappe.db.get_all(
				ASSIGNMENT,
				filters={"emp_id": employee["emp_id"]},
				fields=["name", "emp_id", "project_id", "project_name", "project_description", "is_admin"],
			)
		)
		assignments.sort(key=lambda a: (a.project_name or "").lower())
	hours = _get_hours([a.name for a in assignments], month_start)
	active = _active_assignments(assignments)

	rows = []
	for assignment in assignments:
		row_hours = hours.get(assignment.name, {})
		if assignment.name not in active and not row_hours:
			continue  # left the project; only show months that still have their hours
		rows.append(
			{
				"assignment": assignment.name,
				"project_id": assignment.project_id,
				"project_name": assignment.project_name,
				"project_description": assignment.project_description or "",
				"is_admin": cint(assignment.is_admin),
				"active": assignment.name in active,
				"hours": row_hours,
				"total": flt(sum(row_hours.values()), 2),
			}
		)

	holidays = _get_holidays(month_start)
	days = [_day_info(d, is_date_editable(d, today), holidays) for d in _month_days(month_start)]

	return {
		"employee": employee,
		"month": month_start.strftime("%Y-%m"),
		"month_label": month_start.strftime("%B %Y"),
		"today": str(today),
		"is_current_month": month_start == get_first_day(today),
		"edit_grace_day": EDIT_GRACE_DAY,
		"max_hours_per_day": MAX_HOURS_PER_DAY,
		"days": days,
		"rows": rows,
		"leaves": _get_leaves([employee["emp_id"]], month_start).get(employee["emp_id"], {}) if employee else {},
		"leave_types": list(LEAVE_TYPES),
		"downloadable_projects": _get_downloadable_projects(employee and employee["emp_id"]),
	}


@frappe.whitelist(methods=["POST"])
def save_my_timesheet(month: str, entries: str | list | None = None, leaves: str | list | None = None):
	"""Save changed cells and days off, all or nothing.

	`entries` = [{assignment, date, hours}]; empty/0 hours clears the cell.
	`leaves` = [{date, leave_type}]; leave_type "Leave", or empty to clear the day off.
	"""
	employee = _get_current_employee()
	if not employee:
		frappe.throw(_("Your login is not linked to an employee record."), frappe.PermissionError)
	emp_id = employee["emp_id"]
	entries = _parse_list(entries, "Entries")
	leaves = _parse_list(leaves, "Leaves")

	own_assignments = {
		a.name: a
		for a in frappe.db.get_all(ASSIGNMENT, filters={"emp_id": emp_id}, fields=["name", "emp_id", "project_id"])
	}
	active = _active_assignments(list(own_assignments.values()))
	today = _today()

	# Normalise and check every change before writing any of them.
	changes = {}
	for item in entries:
		assignment = (item or {}).get("assignment")
		if assignment not in own_assignments:
			frappe.throw(_("You are not assigned to this project."), frappe.PermissionError)
		if assignment not in active:
			frappe.throw(
				_("You are no longer on project {0}, so its hours cannot change.").format(
					own_assignments[assignment].project_id
				),
				frappe.PermissionError,
			)
		entry_date = _editable_date(item.get("date"), today)
		raw_hours = item.get("hours")
		hours = flt(raw_hours, 2) if raw_hours not in (None, "") else 0
		if not 0 <= hours <= MAX_HOURS_PER_DAY:
			frappe.throw(_("Hours must be between 0 and {0}.").format(MAX_HOURS_PER_DAY))
		changes[(assignment, entry_date)] = hours

	leave_changes = {}
	for item in leaves:
		leave_date = _editable_date((item or {}).get("date"), today)
		leave_type = (item.get("leave_type") or "").strip() or None
		if leave_type and leave_type not in LEAVE_TYPES:
			frappe.throw(_("Day off type must be one of: {0}.").format(", ".join(LEAVE_TYPES)))
		if leave_type and is_off_day(leave_date):
			frappe.throw(_("{0} is a weekly off day, so it does not need leave.").format(leave_date.strftime("%d-%b-%Y")))
		if leave_type and frappe.db.exists(HOLIDAY, {"holiday_date": leave_date}):
			frappe.throw(_("{0} is a public holiday, so it does not need leave.").format(leave_date.strftime("%d-%b-%Y")))
		leave_changes[leave_date] = leave_type

	if not changes and not leave_changes:
		return get_my_timesheet(month)

	# Existing hours and days off on the affected dates, across all of the employee's projects.
	dates = sorted({d for _a, d in changes} | set(leave_changes))
	existing = {
		(e.assignment, getdate(e.entry_date)): e
		for e in frappe.db.get_all(
			ENTRY,
			filters={"emp_id": emp_id, "entry_date": ["in", dates]},
			fields=["name", "assignment", "entry_date", "hours"],
		)
	}
	existing_leaves = {
		getdate(row.leave_date): row
		for row in frappe.db.get_all(
			LEAVE, filters={"emp_id": emp_id, "leave_date": ["in", dates]}, fields=["name", "leave_date", "leave_type"]
		)
	}

	# Check the final state of each day, so moving hours between projects (or from hours to
	# a day off) in one save works.
	day_totals = defaultdict(float)
	for (assignment, entry_date), entry in existing.items():
		day_totals[entry_date] += flt(entry.hours)
	for (assignment, entry_date), hours in changes.items():
		previous = existing.get((assignment, entry_date))
		day_totals[entry_date] += hours - (flt(previous.hours) if previous else 0)
	for entry_date in dates:
		total = flt(day_totals[entry_date], 2)
		if total > MAX_HOURS_PER_DAY:
			frappe.throw(
				_("Total hours on {0} would be {1}, more than {2}.").format(
					entry_date.strftime("%d-%b-%Y"), total, MAX_HOURS_PER_DAY
				)
			)
		previous_leave = existing_leaves.get(entry_date)
		final_leave = leave_changes.get(entry_date, previous_leave and previous_leave.leave_type)
		if final_leave and total > 0:
			frappe.throw(
				_("{0} is marked as {1}, so it cannot also have hours. Clear one of them.").format(
					entry_date.strftime("%d-%b-%Y"), final_leave
				)
			)

	# 1. Days off being cleared, so hours can go on those days.
	for leave_date, leave_type in leave_changes.items():
		if not leave_type and leave_date in existing_leaves:
			frappe.delete_doc(LEAVE, existing_leaves[leave_date].name, ignore_permissions=True)

	# 2. Hours: reductions before increases so the per-entry daily check never sees a transient overflow.
	def reduction_first(key):
		previous = existing.get(key)
		return changes[key] - (flt(previous.hours) if previous else 0)

	for key in sorted(changes, key=reduction_first):
		assignment, entry_date = key
		hours = changes[key]
		previous = existing.get(key)
		if previous and not hours:
			frappe.delete_doc(ENTRY, previous.name, ignore_permissions=True)
		elif previous and flt(previous.hours, 2) != hours:
			doc = frappe.get_doc(ENTRY, previous.name)
			doc.hours = hours
			doc.save(ignore_permissions=True)
		elif not previous and hours:
			frappe.get_doc(
				{
					"doctype": ENTRY,
					"assignment": assignment,
					"emp_id": emp_id,
					"project_id": own_assignments[assignment].project_id,
					"entry_date": entry_date,
					"hours": hours,
				}
			).insert(ignore_permissions=True)

	# 3. Days off being set or changed, now that their hours are gone.
	for leave_date, leave_type in leave_changes.items():
		previous_leave = existing_leaves.get(leave_date)
		if not leave_type or (previous_leave and previous_leave.leave_type == leave_type):
			continue
		if previous_leave:
			doc = frappe.get_doc(LEAVE, previous_leave.name)
			doc.leave_type = leave_type
			doc.save(ignore_permissions=True)
		else:
			frappe.get_doc(
				{"doctype": LEAVE, "emp_id": emp_id, "leave_date": leave_date, "leave_type": leave_type}
			).insert(ignore_permissions=True)

	return get_my_timesheet(month)


# ---------------------------------------------------------------------------
# Admin: team view and download (same scope and rows for both)
# ---------------------------------------------------------------------------


def _get_team_scope(project_id: str | None) -> tuple[list[dict], list[str]]:
	"""(projects the user administers, project ids to show). Throws if the user is not an admin."""
	employee = _get_current_employee()
	projects = _get_downloadable_projects(employee and employee["emp_id"])
	allowed = {p["project_id"] for p in projects}
	if not allowed:
		frappe.throw(_("You do not have access to team timesheets."), frappe.PermissionError)
	if project_id:
		if project_id not in allowed:
			frappe.throw(_("You are not an admin of project {0}.").format(project_id), frappe.PermissionError)
		return projects, [project_id]
	return projects, [p["project_id"] for p in projects]


def _get_team_assignments(project_ids: list[str]) -> list:
	"""Every employee on the projects, sorted by employee name then project (the Excel row order)."""
	assignments = _with_project_details(
		frappe.db.get_all(
			ASSIGNMENT,
			filters={"project_id": ["in", project_ids]},
			fields=["name", "emp_id", "employee_name", "project_id", "project_name", "project_description"],
		)
	)
	assignments.sort(key=lambda a: ((a.employee_name or a.emp_id).lower(), (a.project_name or "").lower()))
	return assignments


def _get_missing_days(
	emp_ids: set[str],
	month_start: date,
	today: date,
	leaves: dict[str, dict[str, str]],
	holidays: dict[str, str],
) -> dict[str, list[str]]:
	"""{emp_id: [past working days (before today) with no hours on any project and no day off]}.

	Today is left out because the day is not over yet. Checked across all of the employee's
	projects, so a day spent wholly on another project is not flagged. Weekly offs and public
	holidays are not working days.
	"""
	working_days = [
		d for d in _month_days(month_start) if d < today and not is_off_day(d) and str(d) not in holidays
	]
	if not emp_ids or not working_days:
		return {}
	logged = frappe.db.get_all(
		ENTRY,
		filters={"emp_id": ["in", list(emp_ids)], "entry_date": ["between", [working_days[0], working_days[-1]]]},
		fields=["emp_id", "entry_date"],
		distinct=True,
	)
	logged_days = {(e.emp_id, getdate(e.entry_date)) for e in logged}
	return {
		emp: [str(d) for d in working_days if (emp, d) not in logged_days and str(d) not in leaves.get(emp, {})]
		for emp in emp_ids
	}


@frappe.whitelist(methods=["GET"])
def get_team_timesheet(month: str | None = None, project_id: str | None = None):
	"""Read-only hours of every employee on the projects the user administers."""
	today = _today()
	month_start = _parse_month(month)
	if month_start > get_first_day(today):
		frappe.throw(_("Timesheets for future months are not open yet."))
	projects, project_ids = _get_team_scope(project_id)

	assignments = _get_team_assignments(project_ids)
	hours = _get_hours([a.name for a in assignments], month_start)
	emp_ids = {a.emp_id for a in assignments}
	leaves = _get_leaves(emp_ids, month_start)
	holidays = _get_holidays(month_start)
	missing = _get_missing_days(emp_ids, month_start, today, leaves, holidays)

	rows = []
	for a in assignments:
		row_hours = hours.get(a.name, {})
		rows.append(
			{
				"assignment": a.name,
				"emp_id": a.emp_id,
				"employee_name": a.employee_name or a.emp_id,
				"project_id": a.project_id,
				"project_name": a.project_name,
				"project_description": a.project_description or "",
				"hours": row_hours,
				"total": flt(sum(row_hours.values()), 2),
				"missing_days": missing.get(a.emp_id, []),
				"leaves": leaves.get(a.emp_id, {}),
			}
		)

	return {
		"month": month_start.strftime("%Y-%m"),
		"month_label": month_start.strftime("%B %Y"),
		"today": str(today),
		"is_current_month": month_start == get_first_day(today),
		"days": [_day_info(d, False, holidays) for d in _month_days(month_start)],
		"projects": projects,
		"project_id": project_id or None,
		"rows": rows,
		"summary": {
			"employees": len(emp_ids),
			"total_hours": flt(sum(r["total"] for r in rows), 2),
			"employees_with_missing_days": sum(1 for days in missing.values() if days),
		},
	}


@frappe.whitelist(methods=["GET"])
def download_timesheet(month: str | None = None, project_id: str | None = None):
	"""Excel of every employee's daily hours on the projects the user administers."""
	month_start = _parse_month(month)
	if month_start > get_first_day(_today()):
		frappe.throw(_("Timesheets for future months are not open yet."))
	_projects, project_ids = _get_team_scope(project_id)
	assignments = _get_team_assignments(project_ids)
	hours = _get_hours([a.name for a in assignments], month_start)
	leaves = _get_leaves({a.emp_id for a in assignments}, month_start)

	content = _build_workbook(month_start, assignments, hours, leaves, _get_holidays(month_start))
	scope = project_id or "All_Projects"
	frappe.response.filename = f"Timesheet_{scope}_{month_start.strftime('%b_%Y')}.xlsx"
	frappe.response.filecontent = content
	frappe.response.type = "binary"


def _build_workbook(month_start: date, assignments: list, hours: dict, leaves: dict, holidays: dict) -> bytes:
	days = _month_days(month_start)
	fixed_headers = ["Emp ID", "Name", "Project ID", "Project Name", "Project Description", "Total"]
	first_day_col = len(fixed_headers) + 1
	last_col = len(fixed_headers) + len(days)

	wb = Workbook()
	ws = wb.active
	ws.title = month_start.strftime("%b %Y")

	header_fill = PatternFill("solid", fgColor="1F4E78")
	off_day_fill = PatternFill("solid", fgColor="D9D9D9")
	holiday_fill = PatternFill("solid", fgColor="F8CBCB")
	holiday_header_fill = PatternFill("solid", fgColor="C00000")
	leave_fill = PatternFill("solid", fgColor="E0F2FE")
	total_fill = PatternFill("solid", fgColor="DDEBF7")
	thin = Side(style="thin", color="BFBFBF")
	border = Border(left=thin, right=thin, top=thin, bottom=thin)
	center = Alignment(horizontal="center", vertical="center")

	# Row 1: title
	ws.cell(row=1, column=1, value=f"Timesheet - {month_start.strftime('%B %Y')}").font = Font(bold=True, size=14)

	# Row 2: headers, Row 3: weekdays
	for col, label in enumerate(fixed_headers, 1):
		ws.cell(row=2, column=col, value=label)
		ws.merge_cells(start_row=2, start_column=col, end_row=3, end_column=col)
	for offset, d in enumerate(days):
		col = first_day_col + offset
		ws.cell(row=2, column=col, value=f"{d.day}-{calendar.month_abbr[d.month]}")
		ws.cell(row=3, column=col, value=calendar.day_abbr[d.weekday()])
	for row in (2, 3):
		for col in range(1, last_col + 1):
			cell = ws.cell(row=row, column=col)
			cell.font = Font(bold=True, color="FFFFFF")
			cell.fill = header_fill
			cell.alignment = center
			cell.border = border
	for offset, d in enumerate(days):
		if str(d) in holidays:
			for row in (2, 3):
				ws.cell(row=row, column=first_day_col + offset).fill = holiday_header_fill

	# Data rows
	row_idx = 4
	day_totals = [0.0] * len(days)
	for a in assignments:
		row_hours = hours.get(a.name, {})
		row_leaves = leaves.get(a.emp_id, {})
		values = [a.emp_id, a.employee_name or a.emp_id, a.project_id, a.project_name, a.project_description or ""]
		for col, value in enumerate(values, 1):
			ws.cell(row=row_idx, column=col, value=value).border = border
		total_cell = ws.cell(row=row_idx, column=len(fixed_headers), value=flt(sum(row_hours.values()), 2))
		total_cell.font = Font(bold=True)
		total_cell.fill = total_fill
		total_cell.border = border
		total_cell.number_format = "0.00"
		for offset, d in enumerate(days):
			value = row_hours.get(str(d))
			cell = ws.cell(row=row_idx, column=first_day_col + offset, value=value)
			cell.border = border
			cell.alignment = center
			cell.number_format = "0.00"
			if str(d) in holidays:
				cell.fill = holiday_fill
			elif is_off_day(d):
				cell.fill = off_day_fill
			leave_type = row_leaves.get(str(d))
			if leave_type and value is None:
				cell.value = LEAVE_CODES[leave_type]
				cell.fill = leave_fill
				cell.font = Font(bold=True, color="0369A1")
			if value:
				day_totals[offset] += value
		row_idx += 1

	# Totals row
	ws.cell(row=row_idx, column=1, value="Total")
	ws.merge_cells(start_row=row_idx, start_column=1, end_row=row_idx, end_column=len(fixed_headers) - 1)
	ws.cell(row=row_idx, column=len(fixed_headers), value=flt(sum(day_totals), 2))
	for offset, total in enumerate(day_totals):
		ws.cell(row=row_idx, column=first_day_col + offset, value=flt(total, 2) or None)
	for col in range(1, last_col + 1):
		cell = ws.cell(row=row_idx, column=col)
		cell.font = Font(bold=True)
		cell.fill = total_fill
		cell.border = border
		cell.number_format = "0.00"
		if col >= len(fixed_headers):
			cell.alignment = center

	# Legend: day-off codes, weekly offs and the month's holidays
	legend = ["L = Leave. Grey columns = weekly off (Sundays, 1st and 3rd Saturdays)."]
	if holidays:
		legend.append(
			"Red columns = public holidays: "
			+ ", ".join(f"{getdate(d).day}-{calendar.month_abbr[getdate(d).month]} {name}" for d, name in sorted(holidays.items()))
		)
	for i, text in enumerate(legend):
		ws.cell(row=row_idx + 2 + i, column=1, value=text).font = Font(italic=True, color="595959")

	# Column widths
	for col, width in enumerate([12, 26, 14, 26, 32, 10], 1):
		ws.column_dimensions[get_column_letter(col)].width = width
	for col in range(first_day_col, last_col + 1):
		ws.column_dimensions[get_column_letter(col)].width = 8
	for row in range(4, row_idx):
		ws.cell(row=row, column=5).alignment = Alignment(wrap_text=True, vertical="top")

	# Freeze the header rows and the employee/project columns, like the on-screen grid.
	ws.freeze_panes = ws.cell(row=4, column=first_day_col)

	output = io.BytesIO()
	wb.save(output)
	return output.getvalue()
