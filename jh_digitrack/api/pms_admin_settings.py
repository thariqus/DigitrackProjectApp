import frappe

@frappe.whitelist(methods=["GET"])
def get_pms_settings():
    settings = frappe.get_single("PMS Settings")

    return {
        "min_no_of_goals": settings.minimum_no_of_goals,
        "min_value": settings.min_value,
        "max_value": settings.max_value,
        "enable_goal_submission": settings.enable_goal_submission,
        "enable_goal_evaluation": settings.enable_goal_evaluation,
        "enable_yearly_appraisal": settings.enable_yearly_appraisal,
        "email_template": settings.email_template,
        "goal_open_year": settings.goal_open_year,
        "goal_plan_window_open": settings.goal_plan_window_open,
        "goal_open_quarter": settings.goal_open_quarter,
        "rows": [
            {
                "year": row.year,
                "quaterly": row.quaterly,
                "from": row.from_date,
                "to": row.to_date,
                "current": row.is_current,
            }
            for row in settings.pms_settings_table
        ]
    }


import frappe

@frappe.whitelist(methods=["POST"])
def save_pms_settings(
    min_no_of_goals=None,
    min_value=None,
    max_value=None,
    enable_goal_submission=None,
    enable_goal_evaluation=None,
    enable_yearly_appraisal=None,
    email_template=None,
    rows=None,
    goal_open_year=None,
    goal_plan_window_open=None,
    goal_open_quarter=None,
):
    _check_can_edit_settings()
    settings = frappe.get_single("PMS Settings")

    settings.minimum_no_of_goals = min_no_of_goals
    settings.min_value = min_value
    settings.max_value = max_value
    settings.enable_goal_submission = enable_goal_submission
    settings.enable_goal_evaluation = enable_goal_evaluation
    settings.enable_yearly_appraisal = enable_yearly_appraisal
    settings.email_template = email_template
    _set_goal_plan_settings(settings, goal_open_year, goal_plan_window_open, goal_open_quarter)

    # The year in progress before this save: a new year may open only once it has all four quarters.
    previous_year = next((row.year for row in settings.pms_settings_table if row.is_current), None)
    settings.set("pms_settings_table", [])

    for row in rows or []:
        settings.append("pms_settings_table", {
            "year": row.get("year"),
            "quaterly": row.get("quaterly"),
            "from_date": row.get("from"),
            "to_date": row.get("to"),
            "is_current": row.get("current"),
        })

    _follow_goal_period(settings, previous_year)
    settings.save(ignore_permissions=True)
    frappe.db.commit()

    return {"message": "PMS Settings updated successfully"}


def _set_goal_plan_settings(settings, open_year, planning_open, open_quarter):
    """Goal plan settings change only when the caller sends them (row deletes don't)."""
    if open_year is not None:
        open_year = str(open_year).strip()
        if open_year and not (open_year.isdigit() and len(open_year) == 4):
            frappe.throw(frappe._("Goal Plan Open Year must be a year, e.g. 2029."))
        settings.goal_open_year = open_year
    if planning_open is not None:
        settings.goal_plan_window_open = frappe.utils.cint(planning_open)
    if open_quarter is not None:
        if open_quarter not in ("", "Q1", "Q2", "Q3", "Q4"):
            frappe.throw(frappe._("Open Quarter must be Q1, Q2, Q3 or Q4."))
        settings.goal_open_quarter = open_quarter


QUARTER_DATES = {"Q1": ("01-01", "03-31"), "Q2": ("04-01", "06-30"), "Q3": ("07-01", "09-30"), "Q4": ("10-01", "12-31")}


def _follow_goal_period(settings, previous_year=None):
    """The goal plan's open year and quarter is the current period: its row is added once, with
    default dates (HR can change them), and is the only one marked current."""
    year, quarter = settings.goal_open_year, settings.goal_open_quarter
    if not (year and quarter in QUARTER_DATES):
        return
    key = f"{year} {quarter}"
    _check_year_complete(settings, previous_year, str(year))
    if not any(row.quaterly == key for row in settings.pms_settings_table):
        start, end = QUARTER_DATES[quarter]
        settings.append("pms_settings_table", {
            "year": str(year), "quaterly": key, "from_date": f"{year}-{start}", "to_date": f"{year}-{end}",
        })
    for row in settings.pms_settings_table:
        row.is_current = 1 if row.quaterly == key else 0


def _check_year_complete(settings, previous_year, year):
    """A new year opens only when the year in progress before this save has all four quarters."""
    if not previous_year or str(previous_year) == year:
        return
    opened = {(row.quaterly or "").split(" ")[-1] for row in settings.pms_settings_table if row.year == previous_year}
    missing = [q for q in QUARTER_DATES if q not in opened]
    if missing:
        frappe.throw(
            frappe._("{0} is not complete: open {1} of {0} before opening {2}.").format(
                previous_year, ", ".join(missing), year
            )
        )


def _check_can_edit_settings():
    """Only PMS admins see Admin Settings in the portal; enforce the same on the server."""
    user = frappe.session.user
    if user == "Administrator" or "System Manager" in frappe.get_roles(user):
        return
    flags = frappe.db.get_value(
        "PMS Employees", {"employee_email": user}, ["pms_admin", "super_admin"], as_dict=True
    ) or {}
    if not (flags.get("pms_admin") or flags.get("super_admin")):
        frappe.throw(frappe._("Only a PMS admin can change PMS settings."), frappe.PermissionError)
