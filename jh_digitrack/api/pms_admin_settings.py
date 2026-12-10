import frappe

@frappe.whitelist(methods=["GET"])
def get_pms_settings():
    _check_can_edit_settings()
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
        "q4_not_approved": _q4_not_approved(settings.goal_open_year),
        "bell_curve": [
            {"rating": row.rating, "expected_percentage": row.expected_percentage}
            for row in settings.bell_curve_ratings
        ],
        "rows": [
            {
                "year": row.year,
                "quaterly": row.quaterly,
                "from": row.from_date,
                "to": row.to_date,
                "current": row.is_current,
                "closed": row.check_appraisal_cycle,
                "remark": row.remark,
            }
            for row in settings.pms_settings_table
        ]
    }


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
    bell_curve=None,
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

    _set_period_rows(settings, rows or [])
    if bell_curve is not None:
        _set_bell_curve(settings, frappe.parse_json(bell_curve) or [])
    settings.save(ignore_permissions=True)
    frappe.db.commit()

    return {"message": "PMS Settings updated successfully"}


def _set_goal_plan_settings(settings, open_year, planning_open, open_quarter):
    """Goal plan settings change only when the caller sends them (row deletes don't).
    PMS Settings validates them on save."""
    if open_year is not None:
        settings.goal_open_year = str(open_year).strip()
    if planning_open is not None:
        settings.goal_plan_window_open = frappe.utils.cint(planning_open)
    if open_quarter is not None:
        settings.goal_open_quarter = open_quarter


def _set_period_rows(settings, rows):
    """Replace the period table with the rows sent. A row the screen does not show
    (closed cycle, its remark) keeps those values from the saved row."""
    saved = {row.quaterly: row for row in settings.pms_settings_table}
    settings.set("pms_settings_table", [])
    for row in rows:
        old = saved.get(row.get("quaterly"))
        settings.append("pms_settings_table", {
            "year": row.get("year"),
            "quaterly": row.get("quaterly"),
            "from_date": row.get("from"),
            "to_date": row.get("to"),
            "is_current": row.get("current"),
            "check_appraisal_cycle": old.check_appraisal_cycle if old else 0,
            "remark": old.remark if old else None,
        })


def _set_bell_curve(settings, rows):
    """Expected % per rating (1-5). PMS Settings checks they total 100."""
    settings.set("bell_curve_ratings", [])
    for row in rows:
        if row.get("expected_percentage") in (None, ""):
            continue
        settings.append("bell_curve_ratings", {
            "rating": frappe.utils.cint(row.get("rating")),
            "expected_percentage": frappe.utils.flt(row.get("expected_percentage")),
        })


def _q4_not_approved(year):
    """Employees of the open year whose approved plan has no approved Q4 yet:
    their yearly review is not ready when the year-end appraisal starts."""
    if not year:
        return 0
    plans = frappe.get_all("JH Goal Plan", filters={"year": str(year), "docstatus": 1}, pluck="name")
    if not plans:
        return 0
    done = set(frappe.get_all(
        "JH Goal Quarterly Review",
        filters={"goal_plan": ["in", plans], "quarter": "Q4", "docstatus": 1},
        pluck="goal_plan",
    ))
    return len(set(plans) - done)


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
