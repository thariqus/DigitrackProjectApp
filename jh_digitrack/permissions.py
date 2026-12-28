import frappe

PROJECT_ADMIN_ROLES = {"System Manager", "JH Digitrack Admin"}


PROJECT_ADMIN_ROLES = {"System Manager", "JH Digitrack Admin"}


def travel_request_query(user):
    if not user:
        user = frappe.session.user

    jh_user = frappe.db.get_value("JH User Master", {"user": user}, "name")

    return f"""
        (`tabJH Travel Request`.owner = {frappe.db.escape(user)}
        OR `tabJH Travel Request`.assigned_to = {frappe.db.escape(jh_user)}
        OR `tabJH Travel Request`.po_assigned_to = {frappe.db.escape(jh_user)}
        OR `tabJH Travel Request`.requested_by IN (
            SELECT name FROM `tabJH User Master` WHERE reporting_manager = {frappe.db.escape(jh_user)}
        )
        OR {frappe.db.escape(user)} IN (
            SELECT parent FROM `tabHas Role` WHERE role = 'JH Credit Card Holder'
        ))
    """


# ---- Projects -------------------------------------------------------------
# A Project is visible to the people who work on it and to their managers:
# - "my" Projects: the user created it or is in its Participant List.
#   The user can edit these.
# - "team" Projects: created by, or with a participant from, one of the
#   user's team members (the same team as J-Reflect: employees whose manager
#   in PMS Employees is the user). The user can only view these.
# Project admins see and edit every Project.

# Permission types that only look at a Project or Item. Every other type
# (write, delete, email, share...) changes something or acts on it.
VIEW_PTYPES = {"read", "select", "print", "export", "report"}


def is_project_admin(user: str | None = None) -> bool:
    user = user or frappe.session.user
    return user == "Administrator" or bool(PROJECT_ADMIN_ROLES & set(frappe.get_roles(user)))


def _team_members(user: str, employee_code: str | None) -> set[str]:
    """JH User Master names of the user's team members, as in J-Reflect:
    the employees whose manager in PMS Employees is the user (direct reports)."""
    or_filters = {"manager_email": user}
    if employee_code:
        or_filters["manager_code"] = employee_code
    codes = set(frappe.get_all("PMS Employees", or_filters=or_filters, pluck="employee_code")) - {None, ""}
    if not codes:
        return set()
    return set(frappe.get_all("JH User Master", filters={"employee_code": ["in", list(codes)]}, pluck="name"))


def _projects_of(employees: set[str], users: set[str]) -> set[str]:
    projects: set[str] = set()
    if employees:
        projects.update(frappe.get_all(
            "JH Project Participant",
            filters={"parenttype": "JH Project", "parentfield": "participants", "employee": ["in", list(employees)]},
            pluck="parent",
        ))
    if users:
        projects.update(frappe.get_all(
            "JH Project", or_filters={"created_by": ["in", list(users)], "owner": ["in", list(users)]}, pluck="name",
        ))
    return projects


def project_scope(user: str | None = None) -> dict[str, set[str]]:
    """The user's "my" and "team" Project names, cached for the request."""
    user = user or frappe.session.user
    cache = getattr(frappe.local, "jh_project_scope", None)
    if cache is None:
        cache = frappe.local.jh_project_scope = {}
    if user not in cache:
        me = frappe.db.get_value("JH User Master", {"user": user}, ["name", "employee_code"], as_dict=True)
        employee = me.name if me else None
        team_employees = _team_members(user, me.employee_code if me else None) - {employee}
        team_users = set(frappe.get_all("JH User Master", filters={"name": ["in", list(team_employees)]}, pluck="user")) - {None, ""} if team_employees else set()
        my = _projects_of({employee} if employee else set(), {user})
        cache[user] = {
            "my": my,
            # A Project the user is on stays under "my", where it can be edited.
            "team": _projects_of(team_employees, team_users) - my,
        }
    return cache[user]


def _visible_projects(user: str) -> set[str]:
    scope = project_scope(user)
    return scope["my"] | scope["team"]


def check_project_comment(doc, method=None):
    """Comment doc event: only people who can edit a Project or Item may comment
    on it. Frappe's comment API checks read access only, which a manager has on
    every team Project."""
    if doc.comment_type != "Comment" or doc.reference_doctype not in ("JH Project", "JH Project Item"):
        return
    if not doc.reference_name or not frappe.db.exists(doc.reference_doctype, doc.reference_name):
        return
    frappe.get_doc(doc.reference_doctype, doc.reference_name).check_permission("write")


def _in_condition(column: str, names: set[str]) -> str:
    if not names:
        return "1=0"
    return f"{column} in ({', '.join(frappe.db.escape(name) for name in sorted(names))})"


def project_query(user):
    user = user or frappe.session.user
    if is_project_admin(user):
        return ""
    return _in_condition("`tabJH Project`.name", _visible_projects(user))


def project_item_query(user):
    user = user or frappe.session.user
    if is_project_admin(user):
        return ""
    return _in_condition("`tabJH Project Item`.project", _visible_projects(user))


def project_has_permission(doc, ptype=None, user=None):
    user = user or frappe.session.user
    if is_project_admin(user) or ptype == "create" or doc.is_new():
        return True
    if (ptype or "read") in VIEW_PTYPES:
        return doc.name in _visible_projects(user)
    return doc.name in project_scope(user)["my"]


def project_item_has_permission(doc, ptype=None, user=None):
    """Items follow their Project: view on team Projects, edit on my Projects."""
    user = user or frappe.session.user
    if is_project_admin(user):
        return True
    if (ptype or "read") in VIEW_PTYPES:
        return doc.project in _visible_projects(user)
    return doc.project in project_scope(user)["my"]


# ---- Goal plans and quarterly reviews ---------------------------------------
# An employee sees their own records; a reporting manager sees their direct
# reports'. Goal admins see everything.


def goal_plan_query(user=None):
    return _goal_query("JH Goal Plan", user)


def goal_quarterly_review_query(user=None):
    return _goal_query("JH Goal Quarterly Review", user)


def goal_has_permission(doc, ptype=None, user=None):
    from jh_digitrack.api.helpers.goal_access import is_goal_admin, jh_user_of

    user = user or frappe.session.user
    if is_goal_admin(user):
        return True
    if doc.is_new() and not doc.employee:
        return True
    me = jh_user_of(user)
    return bool(me) and me in (doc.employee, doc.reporting_manager)


def _goal_query(doctype, user):
    from jh_digitrack.api.helpers.goal_access import is_goal_admin, jh_user_of

    user = user or frappe.session.user
    if is_goal_admin(user):
        return ""
    me = jh_user_of(user)
    if not me:
        return "1=0"
    me = frappe.db.escape(me)
    return f"(`tab{doctype}`.employee = {me} OR `tab{doctype}`.reporting_manager = {me})"


# ---------------------------------------------------------------------------
# JH Adhoc Request: the requester, the approvers and admins see a request.
# ---------------------------------------------------------------------------

ADHOC_ADMIN_ROLES = {"System Manager", "JH Digitrack Admin"}


def _is_adhoc_admin(user: str) -> bool:
    return user == "Administrator" or bool(ADHOC_ADMIN_ROLES & set(frappe.get_roles(user)))


def adhoc_request_query(user=None):
    user = user or frappe.session.user
    if _is_adhoc_admin(user):
        return ""
    user = frappe.db.escape(user)
    return f"""(`tabJH Adhoc Request`.requester_user = {user} OR `tabJH Adhoc Request`.name in (
        select parent from `tabJH Adhoc Request Approver`
        where parenttype = 'JH Adhoc Request' and approver_user = {user} and received_on is not null)
        OR `tabJH Adhoc Request`.name in (
        select parent from `tabJH Adhoc Request Log` where parenttype = 'JH Adhoc Request' and actor = {user}))"""


def adhoc_request_has_permission(doc, ptype=None, user=None):
    user = user or frappe.session.user
    if _is_adhoc_admin(user):
        return True
    if (ptype or "read") not in ("read", "print", "export"):
        return False  # every change goes through jh_digitrack.api.adhoc_approval
    # An approver at a later level sees the request only when it reaches them.
    return (doc.requester_user == user or any(r.approver_user == user and r.received_on for r in doc.approvers)
        or any(log.actor == user for log in doc.logs))


def adhoc_file_has_permission(doc, ptype=None, user=None):
    """Files of an ad-hoc request change only through jh_digitrack.api.adhoc_attachment.

    Frappe lets the owner of a File edit or delete it, which would skip the checks that protect
    signed files. Returning None leaves every other File to Frappe's own rules.
    """
    if (ptype or "read") not in ("create", "write", "delete", "share"):
        return None
    # The saved link matters too: a caller could clear it on the document in memory.
    saved = frappe.db.get_value(
        "File", doc.name, ["attached_to_doctype", "attached_to_name", "is_private", "file_url"], as_dict=True
    ) if doc.name else None
    links = {(doc.attached_to_doctype, doc.attached_to_name)}
    if saved:
        links.add((saved.attached_to_doctype, saved.attached_to_name))
        if saved.is_private and not frappe.utils.cint(doc.is_private):
            # Files with the same content share one file on disk, so making a copy public exposes them all.
            links |= set(frappe.get_all("File", filters={"file_url": saved.file_url},
                fields=["attached_to_doctype", "attached_to_name"], as_list=True))
    if any(dt == "JH Adhoc Request" and name and frappe.db.exists(dt, name) for dt, name in links):
        return False
    return None
