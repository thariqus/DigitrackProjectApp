import frappe
from frappe import _
from frappe.utils import cint, flt
from jh_digitrack.api.helpers.email import send_notification_email, send_template_email

# JH Email Template names for the two MD emails (subject/body live in the template)
MD_FYI_TEMPLATE = "Property MD FYI"
MD_APPROVAL_TEMPLATE = "Property MD Approval Request"

ROLE_PRIORITY = [
    "module_admin",
    "cfo",
    "md",
    "admin_hod",
    "fc",
    "approver_1",
    "approver_2",
    "approver_3",
    "approver_4",
    "approver_5",
    "approver_6",
    "property_dept",
    "gl_team",
    "licensing",
]

ACTIVE_RENEWAL_STATES = [
    "Draft",
    "Pending Approver 1",
    "Pending Approver 2",
    "Pending Approver 3",
    "Pending Approver 4",
    "Pending Approver 5",
    "Pending Approver 6",
    "Pending Cheque Details",
    "Pending Admin HOD",
    "Pending FC",
    "Pending CFO",
    "Pending MD",
    "Pending Property PO",
    "Pending MIRO",
]

# A Vacated or Closed property is no longer rented, so it has no renewal to
# track: leave it out of renewal-date counts (due soon, active, overdue).
IN_USE_PROPERTY = {"property_status": ["not in", ["Vacated", "Closed"]]}

# Full set of possible sendback targets per state.
# Dynamic approver states that don't exist for a given property are filtered
# out by _get_valid_sendback_options() before being sent to the client.
_ALL_APPROVER_STATES = {
    "Pending Approver 1", "Pending Approver 2", "Pending Approver 3",
    "Pending Approver 4", "Pending Approver 5", "Pending Approver 6",
}

SENDBACK_TRANSITIONS = {
    "Pending Approver 1": {"Draft"},
    "Pending Approver 2": {"Pending Approver 1", "Draft"},
    "Pending Approver 3": {"Pending Approver 2", "Pending Approver 1", "Draft"},
    "Pending Approver 4": {"Pending Approver 3", "Pending Approver 2", "Pending Approver 1", "Draft"},
    "Pending Approver 5": {"Pending Approver 4", "Pending Approver 3", "Pending Approver 2", "Pending Approver 1", "Draft"},
    "Pending Approver 6": {"Pending Approver 5", "Pending Approver 4", "Pending Approver 3", "Pending Approver 2", "Pending Approver 1", "Draft"},
    "Pending Cheque Details": _ALL_APPROVER_STATES | {"Draft"},
    "Pending Admin HOD":      _ALL_APPROVER_STATES | {"Pending Cheque Details", "Draft"},
    "Pending FC":             _ALL_APPROVER_STATES | {"Pending Admin HOD", "Pending Cheque Details", "Draft"},
    "Pending CFO":            _ALL_APPROVER_STATES | {"Pending FC", "Pending Admin HOD", "Pending Cheque Details", "Draft"},
    "Pending MD":             _ALL_APPROVER_STATES | {"Pending CFO", "Pending FC", "Pending Admin HOD", "Pending Cheque Details", "Draft"},
    "Pending Property PO":    _ALL_APPROVER_STATES | {"Pending MD", "Pending CFO", "Pending FC", "Pending Admin HOD", "Pending Cheque Details", "Draft"},
    "Pending MIRO":           _ALL_APPROVER_STATES | {"Pending Property PO", "Pending MD", "Pending CFO", "Pending FC", "Pending Admin HOD", "Pending Cheque Details", "Draft"},
}

STATE_ROLE_MAP = {
    "Draft":                  {"licensing", "property_dept", "module_admin", "Administrator"},
    "Pending Approver 1":     {"approver_1", "module_admin", "Administrator"},
    "Pending Approver 2":     {"approver_2", "module_admin", "Administrator"},
    "Pending Approver 3":     {"approver_3", "module_admin", "Administrator"},
    "Pending Approver 4":     {"approver_4", "module_admin", "Administrator"},
    "Pending Approver 5":     {"approver_5", "module_admin", "Administrator"},
    "Pending Approver 6":     {"approver_6", "module_admin", "Administrator"},
    "Pending Cheque Details": {"property_dept", "module_admin", "Administrator"},
    "Pending Admin HOD":      {"admin_hod", "module_admin", "Administrator"},
    "Pending FC":             {"fc", "module_admin", "Administrator"},
    "Pending CFO":            {"cfo", "module_admin", "Administrator"},
    "Pending MD":             {"md", "module_admin", "Administrator"},
    "Pending Property PO":    {"property_dept", "module_admin", "Administrator"},
    "Pending MIRO":           {"gl_team", "module_admin", "Administrator"},
}

WORKFLOW_TRANSITIONS = {
    "submit": {
        "Draft": {
            "roles": {"licensing", "property_dept", "module_admin", "Administrator"},
            "next_state": "Pending Approver 1",
        },
    },

    "approve": {
        "Pending Approver 1": {
            "roles": {"approver_1", "module_admin", "Administrator"},
            "next_state": None,  # dynamic: check approver count
        },
        "Pending Approver 2": {
            "roles": {"approver_2", "module_admin", "Administrator"},
            "next_state": None,  # dynamic: check approver count
        },
        "Pending Approver 3": {
            "roles": {"approver_3", "module_admin", "Administrator"},
            "next_state": None,  # dynamic: check approver count
        },
        "Pending Approver 4": {
            "roles": {"approver_4", "module_admin", "Administrator"},
            "next_state": None,  # dynamic: check approver count
        },
        "Pending Approver 5": {
            "roles": {"approver_5", "module_admin", "Administrator"},
            "next_state": None,  # dynamic: check approver count
        },
        "Pending Approver 6": {
            "roles": {"approver_6", "module_admin", "Administrator"},
            "next_state": "Pending Cheque Details",
        },
        "Pending Cheque Details": {
            "roles": {"property_dept", "module_admin", "Administrator"},
            "next_state": "Pending Admin HOD",
        },
        "Pending Admin HOD": {
            "roles": {"admin_hod", "module_admin", "Administrator"},
            "next_state": "Pending FC",
        },
        "Pending FC": {
            "roles": {"fc", "module_admin", "Administrator"},
            "next_state": "Pending CFO",
        },
        "Pending CFO": {
            "roles": {"cfo", "module_admin", "Administrator"},
            "next_state": None,  # dynamic: >5% → Pending MD, else → Pending Property PO
        },
        "Pending MD": {
            "roles": {"md", "module_admin", "Administrator"},
            "next_state": "Pending Property PO",
        },
        "Pending Property PO": {
            "roles": {"property_dept", "module_admin", "Administrator"},
            "next_state": "Pending MIRO",
        },
        "Pending MIRO": {
            "roles": {"gl_team", "module_admin", "Administrator"},
            "next_state": "Completed",
        },
    },

    "reject": {
        "Pending Approver 1": {"roles": {"approver_1"}, "next_state": "Withdrawn"},
        "Pending Approver 2": {"roles": {"approver_2"}, "next_state": "Withdrawn"},
        "Pending Approver 3": {"roles": {"approver_3"}, "next_state": "Withdrawn"},
        "Pending Approver 4": {"roles": {"approver_4"}, "next_state": "Withdrawn"},
        "Pending Approver 5": {"roles": {"approver_5"}, "next_state": "Withdrawn"},
        "Pending Approver 6": {"roles": {"approver_6"}, "next_state": "Withdrawn"},
        "Pending Admin HOD":  {"roles": {"admin_hod"}, "next_state": "Withdrawn"},
        "Pending FC":         {"roles": {"fc"}, "next_state": "Withdrawn"},
        "Pending CFO":        {"roles": {"cfo"}, "next_state": "Withdrawn"},
        "Pending MD":         {"roles": {"md"}, "next_state": "Withdrawn"},
    },

    "sendback": {
        "Pending Approver 1": {
            "roles": {"approver_1", "module_admin", "Administrator"},
            "next_state": "Draft",
        },
        "Pending Approver 2": {
            "roles": {"approver_2", "module_admin", "Administrator"},
            "next_state": "Pending Approver 1",
        },
        "Pending Approver 3": {
            "roles": {"approver_3", "module_admin", "Administrator"},
            "next_state": "Pending Approver 2",
        },
        "Pending Approver 4": {
            "roles": {"approver_4", "module_admin", "Administrator"},
            "next_state": "Pending Approver 3",
        },
        "Pending Approver 5": {
            "roles": {"approver_5", "module_admin", "Administrator"},
            "next_state": "Pending Approver 4",
        },
        "Pending Approver 6": {
            "roles": {"approver_6", "module_admin", "Administrator"},
            "next_state": "Pending Approver 5",
        },
        "Pending Cheque Details": {
            "roles": {"property_dept", "module_admin", "Administrator"},
            "next_state": None,  # dynamic: last active approver state
        },
        "Pending Admin HOD": {
            "roles": {"admin_hod", "module_admin", "Administrator"},
            "next_state": "Pending Cheque Details",
        },
        "Pending FC": {
            "roles": {"fc", "module_admin", "Administrator"},
            "next_state": "Pending Admin HOD",
        },
        "Pending CFO": {
            "roles": {"cfo", "module_admin", "Administrator"},
            "next_state": "Pending FC",
        },
        "Pending MD": {
            "roles": {"md", "module_admin", "Administrator"},
            "next_state": "Pending CFO",
        },
        "Pending Property PO": {
            "roles": {"property_dept", "module_admin", "Administrator"},
            "next_state": "Pending CFO",
        },
        "Pending MIRO": {
            "roles": {"gl_team", "module_admin", "Administrator"},
            "next_state": "Pending Property PO",
        },
    },

    "withdraw": {
        "Pending Approver 1":     {"roles": {"approver_1", "module_admin", "Administrator"}, "next_state": "Withdrawn"},
        "Pending Approver 2":     {"roles": {"approver_2", "module_admin", "Administrator"}, "next_state": "Withdrawn"},
        "Pending Approver 3":     {"roles": {"approver_3", "module_admin", "Administrator"}, "next_state": "Withdrawn"},
        "Pending Approver 4":     {"roles": {"approver_4", "module_admin", "Administrator"}, "next_state": "Withdrawn"},
        "Pending Approver 5":     {"roles": {"approver_5", "module_admin", "Administrator"}, "next_state": "Withdrawn"},
        "Pending Approver 6":     {"roles": {"approver_6", "module_admin", "Administrator"}, "next_state": "Withdrawn"},
        "Pending Cheque Details": {"roles": {"property_dept", "module_admin", "Administrator"}, "next_state": "Withdrawn"},
        "Pending Admin HOD":      {"roles": {"admin_hod", "module_admin", "Administrator"}, "next_state": "Withdrawn"},
        "Pending FC":             {"roles": {"fc", "module_admin", "Administrator"}, "next_state": "Withdrawn"},
        "Pending CFO":            {"roles": {"cfo", "module_admin", "Administrator"}, "next_state": "Withdrawn"},
        "Pending MD":             {"roles": {"md", "module_admin", "Administrator"}, "next_state": "Withdrawn"},
        "Pending Property PO":    {"roles": {"property_dept", "module_admin", "Administrator"}, "next_state": "Withdrawn"},
        "Pending MIRO":           {"roles": {"gl_team", "module_admin", "Administrator"}, "next_state": "Withdrawn"},
    },
}


def _is_property_approver(user):
    """
    Returns True if user is in the JH Property Approver child table.
    Falls back to checking legacy approver_1/approver_2 columns so existing
    properties don't lose access before the data migration is run.
    """
    if not user:
        return False

    identity_users = {user}
    mapped_email = frappe.db.get_value("JH User Master", {"user": user}, "email")
    user_email = frappe.db.get_value("User", user, "email")
    identity_users.update(value for value in (mapped_email, user_email) if value)

    # Child-table access must not depend on the logged-in user's DocType
    # permissions; approvers are website users and may not have Desk access.
    try:
        approver_rows = frappe.get_all(
            "JH Property Approver",
            filters={
                "approver": ["in", list(identity_users)],
                "parenttype": "JH Property Master",
            },
            pluck="name",
            limit=1,
            ignore_permissions=True,
        )
        if approver_rows:
            return True
    except Exception:
        pass

    # --- legacy fallback ---
    try:
        rows = frappe.db.sql(
            """
            SELECT COUNT(*)
            FROM `tabJH Property Master`
            WHERE approver_1 IN %(users)s OR approver_2 IN %(users)s
            """,
            {"users": tuple(identity_users)},
        )
        count = rows[0][0] if rows else 0
        return bool(count)
    except Exception:
        return False


def _get_property_approvers_list(property_name):
    """Returns sorted list of approver user emails from the JH Property Approver child table."""
    if not property_name:
        return []
    try:
        rows = frappe.get_all(
            "JH Property Approver",
            filters={"parent": property_name, "parenttype": "JH Property Master"},
            fields=["order", "approver"],
            order_by="`order` asc",
            ignore_permissions=True,
        )
        return [r.approver for r in rows if r.approver]
    except Exception:
        return []


def _get_valid_sendback_options(renewal, current_state):
    """Filter SENDBACK_TRANSITIONS options to only include approver states that exist."""
    all_options = SENDBACK_TRANSITIONS.get(current_state, set())
    if not all_options or not renewal or not renewal.property:
        return all_options

    approvers = _get_property_approvers_list(renewal.property)
    n = len(approvers)
    valid = set()
    for option in all_options:
        if not option.startswith("Pending Approver"):
            valid.add(option)
        else:
            try:
                idx = int(option.split("Pending Approver ")[1])
                if n >= idx:
                    valid.add(option)
            except (IndexError, ValueError):
                pass
    return valid


def _get_active_delegators(user, delegation_types=None):
    """Returns list of users who have an active delegation to `user`."""
    filters = {"delegate": user, "status": "Active"}
    if delegation_types:
        filters["delegation_type"] = ["in", list(delegation_types)]

    return frappe.get_all(
        "JH Delegation",
        filters=filters,
        pluck="delegator",
        ignore_permissions=True,
    )

def _get_role_match_candidates(user, document=None):
    """
    Returns users to check for an underlying frappe role: `user`'s direct active
    delegators, plus - when a document is given - every earlier link in an Ad-Hoc
    re-delegation chain (A -> B -> C: when checking C, also consider A, since A may
    hold the role while B, a mid-chain delegatee, does not).
    """
    candidates = list(_get_active_delegators(user))
 
    if document:
        seen = set(candidates) | {user}
        frontier = list(candidates)
        depth = 0
        while frontier and depth < 10:
            next_frontier = []
            for delegatee in frontier:
                prior_delegators = frappe.get_all(
                    "JH Delegation",
                    filters={
                        "delegate": delegatee,
                        "delegation_type": "Ad-Hoc",
                        "reference_doctype": document.doctype,
                        "reference_name": document.name,
                    },
                    pluck="delegator",
                    ignore_permissions=True,
                )
                for prior_delegator in prior_delegators:
                    if prior_delegator not in seen:
                        seen.add(prior_delegator)
                        candidates.append(prior_delegator)
                        next_frontier.append(prior_delegator)
            frontier = next_frontier
            depth += 1
 
    return candidates

def _get_standing_delegators(user):
    """Returns delegators whose Temporary/Permanent delegation grants standing authority."""
    return _get_active_delegators(user, {"Temporary", "Permanent"})


def _get_adhoc_delegated_renewals(user, statuses=None):
    """Returns renewal names delegated to `user` via Ad-Hoc delegation."""
    if statuses is None:
        statuses = ["Active"]
    renewal_names = frappe.get_all(
        "JH Delegation",
        filters={
            "delegate": user,
            "status": ["in", statuses],
            "delegation_type": "Ad-Hoc",
            "reference_doctype": "JH Property Rental Renewal",
        },
        pluck="reference_name",
        ignore_permissions=True,
    )
    return [name for name in renewal_names if name]


def _get_adhoc_delegated_properties(user, statuses=None):
    """Returns property names linked to renewals delegated to `user` via Ad-Hoc."""
    delegated_renewals = _get_adhoc_delegated_renewals(user, statuses=statuses)
    if not delegated_renewals:
        return []

    properties = frappe.get_all(
        "JH Property Rental Renewal",
        filters={"name": ["in", delegated_renewals]},
        pluck="property",
        ignore_permissions=True,
    )
    return [p for p in properties if p]


def _get_visible_adhoc_renewals(user):
    """Returns renewal names delegated to `user` via Ad-Hoc (Active or Expired)."""
    return _get_adhoc_delegated_renewals(user, statuses=["Active", "Expired"])


def _get_visible_adhoc_properties(user):
    """Returns property names linked to renewals delegated to `user` via Ad-Hoc (Active or Expired)."""
    return _get_adhoc_delegated_properties(user, statuses=["Active", "Expired"])


def _has_adhoc_delegated_property(user, property_name):
    """Returns True if `user` has an Ad-Hoc renewal delegation (Active or Expired) for this property."""
    return property_name in _get_visible_adhoc_properties(user)


def _get_approver_properties(user):
    """Returns property names where user or a standing delegator is an approver (any level)."""
    def _fetch_from_child_table(approver):
        try:
            return set(frappe.get_all(
                "JH Property Approver",
                filters={"approver": approver, "parenttype": "JH Property Master"},
                pluck="parent",
                ignore_permissions=True,
            ))
        except Exception:
            return set()

    def _fetch_legacy(approver):
        try:
            rows = frappe.db.sql(
                "SELECT name FROM `tabJH Property Master` WHERE approver_1 = %s OR approver_2 = %s",
                (approver, approver),
            )
            return {r[0] for r in rows}
        except Exception:
            return set()

    props = _fetch_from_child_table(user) or _fetch_legacy(user)
    for delegator in _get_standing_delegators(user):
        props.update(_fetch_from_child_table(delegator) or _fetch_legacy(delegator))
    return list(props)


def _get_row_scoped_properties(approver_props, adhoc_props):
    """
    Union of ad-hoc delegated properties, the approver's own properties, and
    all properties in the approver's divisions (row-level access for users
    without full/admin-level access).
    """
    scoped_names = set(adhoc_props) | set(approver_props)

    if approver_props:
        raw_divisions = frappe.db.get_all(
            "JH Property Master",
            filters={"name": ["in", approver_props]},
            pluck="division_used",
            ignore_permissions=True,
        )
        division_list = list(set(d for d in raw_divisions if d))
        if division_list:
            division_props = frappe.db.get_all(
                "JH Property Master",
                filters={"division_used": ["in", division_list]},
                pluck="name",
                ignore_permissions=True,
            )
            scoped_names.update(division_props)

    return scoped_names


def _get_property_user_context():
    """
    Returns a dict of booleans describing the current user's property access level.
    MD, CFO, Admin HOD and FC are resolved from JH Digitrack Settings.
    Delegation is also checked.
    """
    user = frappe.session.user
    user_roles = set(frappe.get_roles(user))
    settings = frappe.get_single("JH Digitrack Settings")
    is_administrator = user == "Administrator"

    ctx = {
        "user": user,
        "is_admin":        is_administrator or "JH Digitrack Admin" in user_roles,
        "is_md":           is_administrator or user == settings.md_user,
        "is_cfo":          is_administrator or user == settings.cfo_user,
        "is_admin_hod":    is_administrator or user == settings.admin_hod_user,
        "is_fc":           is_administrator or user == settings.fc_user,
        "has_property_dept": is_administrator or "JH Property Department" in user_roles,
        "has_gl_team":     is_administrator or "JH GL Team" in user_roles,
        "is_licensing":    is_administrator or "JH Licensing Team" in user_roles,
    }

    has_direct_access = (
        ctx["is_admin"] or ctx["is_md"] or ctx["is_cfo"]
        or ctx["is_admin_hod"] or ctx["is_fc"]
        or ctx["has_property_dept"] or ctx["has_gl_team"] or ctx["is_licensing"]
    )

    if not has_direct_access and not is_administrator:
        for delegator in _get_standing_delegators(user):
            delegator_roles = set(frappe.get_roles(delegator))
            if "JH Digitrack Admin" in delegator_roles:
                ctx["is_admin"] = True
            if delegator == settings.cfo_user:
                ctx["is_cfo"] = True
            if delegator == settings.md_user:
                ctx["is_md"] = True
            if delegator == settings.admin_hod_user:
                ctx["is_admin_hod"] = True
            if delegator == settings.fc_user:
                ctx["is_fc"] = True
            if "JH Property Department" in delegator_roles:
                ctx["has_property_dept"] = True
            if "JH GL Team" in delegator_roles:
                ctx["has_gl_team"] = True
            if "JH Licensing Team" in delegator_roles:
                ctx["is_licensing"] = True

    return ctx


@frappe.whitelist(methods=["GET"])
def get_property_list(
    search=None,
    emirate=None,
    type_of_property=None,
    division=None,
    business=None,
    expiring_soon=None,
    renewal_filter=None,
    attention_filter=None,
    limit=10,
    page=1,
):
    ctx = _get_property_user_context()
    user = ctx["user"]

    # FC, CFO, and GL Team may not view the properties list
    if ctx["is_fc"] or ctx["is_cfo"] or ctx["has_gl_team"]:
        frappe.throw(_("Not permitted"), frappe.PermissionError)

    has_full_access = (
        ctx["is_admin"] or ctx["is_md"]
        or ctx["is_admin_hod"]
        or ctx["has_property_dept"] or ctx["is_licensing"]
    )

    # Row-level filter applied for approvers/ad-hoc delegates (name-scoped access)
    _property_scope = None

    if not has_full_access:
        approver_props = _get_approver_properties(user)
        adhoc_props = set(_get_visible_adhoc_properties(user))
        if not approver_props and not adhoc_props:
            frappe.throw(_("Not permitted"), frappe.PermissionError)

        _property_scope = _get_row_scoped_properties(approver_props, adhoc_props)

    import json as _json
    filters = {}

    def _parse_filter(value):
        if not value:
            return None
        if isinstance(value, list):
            return value or None
        try:
            parsed = _json.loads(value)
            return parsed if parsed else None
        except (ValueError, TypeError):
            return [value]

    if search:
        filters["property_name"] = ["like", f"%{search}%"]

    emirate_vals = _parse_filter(emirate)
    if emirate_vals:
        filters["emirate"] = ["in", emirate_vals] if len(emirate_vals) > 1 else emirate_vals[0]

    type_vals = _parse_filter(type_of_property)
    if type_vals:
        filters["type_of_property"] = ["in", type_vals] if len(type_vals) > 1 else type_vals[0]

    division_vals = _parse_filter(division)
    if division_vals:
        filters["division_used"] = ["in", division_vals] if len(division_vals) > 1 else division_vals[0]

    business_vals = _parse_filter(business)
    if business_vals:
        filters["business_used"] = ["in", business_vals] if len(business_vals) > 1 else business_vals[0]

    from frappe.utils import add_days, today
    today_str = today()

    if renewal_filter:
        if renewal_filter == "30":
            filters["renewal_date"] = ["between", [today_str, add_days(today_str, 30)]]
        elif renewal_filter == "60":
            filters["renewal_date"] = ["between", [add_days(today_str, 31), add_days(today_str, 60)]]
        elif renewal_filter == "90":
            filters["renewal_date"] = ["between", [add_days(today_str, 61), add_days(today_str, 90)]]
        elif renewal_filter == "overdue":
            filters["renewal_date"] = ["<", today_str]
        elif renewal_filter == "active":
            filters["renewal_date"] = [">", add_days(today_str, 90)]
    elif attention_filter:
        if attention_filter == "overdue_no_renewal":
            properties_with_any_renewal = frappe.get_all(
                "JH Property Rental Renewal",
                filters={"workflow_state": ["in", ACTIVE_RENEWAL_STATES]},
                pluck="property",
                ignore_permissions=True,
            )
            filters["renewal_date"] = ["<", today_str]
            if properties_with_any_renewal:
                filters["name"] = ["not in", list(set(properties_with_any_renewal))]
        elif attention_filter == "hassantuk_expiring_soon":
            filters["hassantuk_expiry"] = ["between", [today_str, add_days(today_str, 30)]]
        elif attention_filter == "cdc_expiring_soon":
            filters["cdc_expiry"] = ["between", [today_str, add_days(today_str, 30)]]
        elif attention_filter == "po_box_expiring_soon":
            filters["po_box_renewal_date"] = ["between", [today_str, add_days(today_str, 30)]]
    elif expiring_soon:
        filters["renewal_date"] = ["between", [today_str, add_days(today_str, 90)]]

    # Match the dashboard counts that link to this list.
    if renewal_filter or attention_filter == "overdue_no_renewal" or expiring_soon:
        filters.update(IN_USE_PROPERTY)

    # Apply row-level scope (union of ad-hoc delegated properties, approver's own
    # properties, and all properties in the approver's divisions). ANDs with any
    # user-supplied division/emirate/etc. filters above.
    if _property_scope is not None:
        filters["name"] = ["in", list(_property_scope)]

    limit = cint(limit)
    page = cint(page)
    start = (page - 1) * limit

    fields = [
        "name", "property_name", "type_of_property", "division_used", "business_used","property_status", 
        "booked_under", "profit_center",
        "number_of_units", "number_of_premises", "premise_number",
        "staff_allocated", "location", "emirate", "country",
        "makani_number", "po_box_number", "po_box_renewal_date",
        "landlord", "real_estate", "current_rent", "renewal_date",
        "landlord_security_deposit", "tenancy_period",
        "electricity_accounts", "electricity_water_security_deposit",
        "internet_connection", "cdc_expiry", "hassantuk_expiry",
    ]

    records = frappe.get_all(
        "JH Property Master",
        filters=filters,
        fields=fields,
        limit=limit,
        start=start,
        order_by="renewal_date asc",
        ignore_permissions=True,
    )
    total = frappe.db.count("JH Property Master", filters=filters, cache=False)
    if records:
        property_names = [r["name"] for r in records]
        active_renewal_props = set(
            frappe.get_all(
                "JH Property Rental Renewal",
                filters={
                    "property": ["in", property_names],
                    "workflow_state": ["not in", ["Completed", "Withdrawn"]],
                },
                pluck="property",
                ignore_permissions=True,
            )
        )
        for r in records:
            r["has_active_renewal"] = r["name"] in active_renewal_props
 
    return {"properties": records, "total": total}


@frappe.whitelist(methods=["GET"])
def get_property_dashboard_counts():
    from frappe.utils import add_days, today

    ctx = _get_property_user_context()
    user = ctx["user"]

    has_full_access = (
        ctx["is_admin"] or ctx["is_md"] or ctx["is_cfo"]
        or ctx["is_admin_hod"] or ctx["is_fc"]
        or ctx["has_property_dept"] or ctx["has_gl_team"] or ctx["is_licensing"]
    )

    base_filters = {}
    property_scope = None
    if not has_full_access:
        approver_props = _get_approver_properties(user)
        adhoc_props = set(_get_visible_adhoc_properties(user))
        if not approver_props and not adhoc_props:
            frappe.throw(_("Not permitted"), frappe.PermissionError)

        property_scope = _get_row_scoped_properties(approver_props, adhoc_props)
        base_filters["name"] = ["in", list(property_scope)]

    today_str = today()

    def _count(extra_filters=None):
        filters = {**base_filters}
        if extra_filters:
            filters.update(extra_filters)
        return frappe.db.count("JH Property Master", filters=filters, cache=False)

    total_properties = _count()
    renewals_30_days = _count({**IN_USE_PROPERTY, "renewal_date": ["between", [today_str, add_days(today_str, 30)]]})
    renewals_60_days = _count({**IN_USE_PROPERTY, "renewal_date": ["between", [add_days(today_str, 31), add_days(today_str, 60)]]})
    renewals_90_days = _count({**IN_USE_PROPERTY, "renewal_date": ["between", [add_days(today_str, 61), add_days(today_str, 90)]]})
    overdue = _count({**IN_USE_PROPERTY, "renewal_date": ["<", today_str]})

    renewal_filters = {"workflow_state": ["in", ACTIVE_RENEWAL_STATES]}
    if property_scope is not None:
        renewal_filters["property"] = ["in", list(property_scope)]

    properties_with_any_renewal = frappe.get_all(
        "JH Property Rental Renewal",
        filters=renewal_filters,
        pluck="property",
        ignore_permissions=True,
    )
    excluded_names = set(properties_with_any_renewal)
    overdue_no_renewal_filters = {**IN_USE_PROPERTY, "renewal_date": ["<", today_str]}
    if property_scope is not None:
        # _count() merges extra_filters over base_filters via dict.update(), so a
        # "name" key here must already be scope-intersected or it clobbers base_filters' scope.
        overdue_no_renewal_filters["name"] = ["in", list(property_scope - excluded_names)]
    elif excluded_names:
        overdue_no_renewal_filters["name"] = ["not in", list(excluded_names)]

    stalled_renewals = frappe.db.count(
        "JH Property Rental Renewal",
        filters={**renewal_filters, "modified": ["<=", add_days(today_str, -7)]},
        cache=False,
    )

    try:
        pending_payload = get_my_pending_renewals()
        pending_my_action = len(pending_payload.get("renewals") or [])
    except Exception:
        pending_my_action = 0

    attention = {
        "overdue_no_renewal": _count(overdue_no_renewal_filters),
        "stalled_renewals": stalled_renewals,
        "pending_my_action": pending_my_action,
        "hassantuk_expiring_soon": _count({"hassantuk_expiry": ["between", [today_str, add_days(today_str, 30)]]}),
        "cdc_expiring_soon": _count({"cdc_expiry": ["between", [today_str, add_days(today_str, 30)]]}),
        "po_box_expiring_soon": _count({"po_box_renewal_date": ["between", [today_str, add_days(today_str, 30)]]}),
    }

    active_properties = _count({**IN_USE_PROPERTY, "renewal_date": [">", add_days(today_str, 90)]})

    return {
        "total_properties": total_properties,
        "active_properties": active_properties,
        "renewals_30_days": renewals_30_days,
        "renewals_60_days": renewals_60_days,
        "renewals_90_days": renewals_90_days,
        "overdue": overdue,
        "attention": attention,
    }


def _attach_approver_names(records):
    """Attach approver_1_name, approver_2_name, approver_3_name (full names) and property_name to each renewal record."""
    if not records:
        return records

    property_names = list({r.get("property") for r in records if r.get("property")})
    if not property_names:
        return records

    property_display_names = dict(
        frappe.get_all(
            "JH Property Master",
            filters={"name": ["in", property_names]},
            fields=["name", "property_name"],
            ignore_permissions=True,
            as_list=True,
        )
    )
    for record in records:
        record["property_name"] = property_display_names.get(record.get("property"), record.get("property"))
        
    approver_rows = frappe.get_all(
        "JH Property Approver",
        filters={"parent": ["in", property_names], "parenttype": "JH Property Master"},
        fields=["parent", "order", "approver"],
        order_by="`order` asc",
        ignore_permissions=True,
    )

    prop_approvers = {}
    for row in approver_rows:
        prop_approvers.setdefault(row["parent"], []).append(row)

    user_emails = {row["approver"] for row in approver_rows if row.get("approver")}
    user_fullnames = {}
    if user_emails:
        users = frappe.get_all(
            "User",
            filters={"name": ["in", list(user_emails)]},
            fields=["name", "full_name"],
            ignore_permissions=True,
        )
        user_fullnames = {u["name"]: u["full_name"] for u in users}

    for record in records:
        rows = sorted(prop_approvers.get(record.get("property"), []), key=lambda x: x.get("order", 0))
        def _name(idx):
            if len(rows) > idx:
                u = rows[idx].get("approver")
                return user_fullnames.get(u, u) if u else None
            return None
        record["approver_1_name"] = _name(0)
        record["approver_2_name"] = _name(1)
        record["approver_3_name"] = _name(2)
        record["approver_4_name"] = _name(3)
        record["approver_5_name"] = _name(4)
        record["approver_6_name"] = _name(5)

    return records


@frappe.whitelist(methods=["GET"])
def get_renewal_list(
    workflow_states=None,
    divisions=None,
    search=None,
    property=None,
    attention_filter=None,
    renewal_period=None,
    limit=10,
    page=1,
):
    import json as _json
    from frappe.utils import add_days, add_months, cint, getdate, today

    ctx = _get_property_user_context()
    user = ctx["user"]

    has_full_access = (
        ctx["is_admin"] or ctx["is_md"] or ctx["is_cfo"]
        or ctx["is_admin_hod"] or ctx["is_fc"]
        or ctx["has_property_dept"] or ctx["has_gl_team"] or ctx["is_licensing"]
    )

    approver_props = []
    adhoc_renewals = []
    adhoc_props = set()

    if not has_full_access:
        approver_props = _get_approver_properties(user)
        adhoc_renewals = _get_visible_adhoc_renewals(user)
        adhoc_props = set(_get_visible_adhoc_properties(user))
        if not approver_props and not adhoc_renewals and not adhoc_props:
            frappe.throw(_("Not permitted"), frappe.PermissionError)
 
        if property:
            # A specific property was requested (e.g. the Property Sheet fetching
            # this property's own renewal history) - scope-check it directly instead
            # of falling through to the broader approver/adhoc filters below, which
            # would otherwise replace it with an unrelated set of properties and
            # surface another property's renewal status.
            property_scope = _get_row_scoped_properties(approver_props, adhoc_props)
            if property not in property_scope:
                frappe.throw(_("Not permitted"), frappe.PermissionError)

    filters = {}

    if workflow_states:
        states = _json.loads(workflow_states) if isinstance(workflow_states, str) else workflow_states
        if states:
            filters["workflow_state"] = ["in", states]

    if divisions:
        divs = _json.loads(divisions) if isinstance(divisions, str) else divisions
        if divs:
            filters["division"] = ["in", divs]

    if search:
        filters["property"] = ["like", f"%{search}%"]

    if property:
        filters["property"] = property

    if attention_filter == "stalled_7_days":
        filters["workflow_state"] = ["in", ACTIVE_RENEWAL_STATES]
        filters["modified"] = ["<=", add_days(today(), -7)]

    if renewal_period:
        current_date = getdate(today())
        if renewal_period == "This Month":
            start_date = current_date.replace(day=1)
            end_date = add_days(add_months(start_date, 1), -1)
            filters["renewal_from"] = ["between", [start_date, end_date]]
        elif renewal_period == "Next 3 Months":
            end_date = add_months(current_date, 3)
            filters["renewal_from"] = ["between", [current_date, end_date]]
        elif renewal_period == "This Year":
            start_date = current_date.replace(month=1, day=1)
            end_date = current_date.replace(month=12, day=31)
            filters["renewal_from"] = ["between", [start_date, end_date]]

    limit = cint(limit)
    page = cint(page)
    start = (page - 1) * limit

    RENEWAL_FIELDS = [
        "name", "property", "current_rent", "proposed_rent", "rent_change_percent",
        "renewal_from", "renewal_to", "division", "workflow_state", "modified", "step_entered_on",
    ]

    if not has_full_access and not property:
        if approver_props and adhoc_renewals:
            seen = set()
            results = []
            for extra_filter in [
                {**filters, "property": ["in", approver_props]},
                {**filters, "name": ["in", adhoc_renewals]},
            ]:
                rows = frappe.get_all(
                    "JH Property Rental Renewal",
                    filters=extra_filter,
                    fields=RENEWAL_FIELDS,
                    order_by="modified desc",
                    ignore_permissions=True,
                )
                for r in rows:
                    if r["name"] not in seen:
                        seen.add(r["name"])
                        results.append(r)
            results.sort(key=lambda x: x.get("modified") or "", reverse=True)
            total = len(results)
            records = results[start: start + limit]
            return {"renewals": _attach_approver_names(records), "total": total}

        elif adhoc_renewals:
            filters["name"] = ["in", adhoc_renewals]
        elif approver_props:
            filters["property"] = ["in", approver_props]

    records = frappe.get_all(
        "JH Property Rental Renewal",
        filters=filters,
        fields=RENEWAL_FIELDS,
        limit=limit,
        start=start,
        order_by="modified desc",
        ignore_permissions=True,
    )
    total = frappe.db.count("JH Property Rental Renewal", filters=filters, cache=False)

    return {"renewals": _attach_approver_names(records), "total": total}


@frappe.whitelist(methods=["GET"])
def get_property_doc(name: str):
    if not name:
        frappe.throw(_("name is required"))

    ctx = _get_property_user_context()
    user = ctx["user"]

    
    has_full_access = (
        ctx["is_admin"] or ctx["is_md"] or ctx["is_cfo"]
        or ctx["is_admin_hod"] or ctx["is_fc"]
        or ctx["has_property_dept"] or ctx["has_gl_team"] or ctx["is_licensing"]
    )

    if not has_full_access:
        approver_props = _get_approver_properties(user)
        adhoc_props = set(_get_visible_adhoc_properties(user))
        # Read-only access should match the Properties list's visibility scope
        # (own + division-mates' properties), not just directly-assigned ones.
        property_scope = _get_row_scoped_properties(approver_props, adhoc_props)
        if name not in property_scope:
            frappe.throw(_("Not permitted"), frappe.PermissionError)

    frappe.flags.ignore_permissions = True
    try:
        doc = frappe.get_doc("JH Property Master", name)
    finally:
        frappe.flags.ignore_permissions = False
    return {"doc": doc.as_dict()}


def _user_can_view_renewal(user, renewal):
    """
    Central read-authorization check for a renewal doc, shared by
    get_renewal_doc and get_renewal_attachment.

    Deliberately independent of Frappe's own DocType permission system:
    approvers are authorized per-property via the JH Property Approver
    child table, not via a Frappe Role, so there's no baseline DocType
    permission for them to hold in the first place.
    """
    ctx = _get_property_user_context()
    has_full_access = (
        ctx["is_admin"] or ctx["is_md"] or ctx["is_cfo"]
        or ctx["is_admin_hod"] or ctx["is_fc"]
        or ctx["has_property_dept"] or ctx["has_gl_team"] or ctx["is_licensing"]
    )
    if has_full_access:
        return True

    if renewal.name in _get_visible_adhoc_renewals(user):
        return True

    if renewal.property:
        approver_users = _get_property_approvers_list(renewal.property)
        if user in approver_users:
            return True

        from jh_digitrack.api.helpers.delegation import resolve_effective_user
        for approver_user in approver_users:
            if resolve_effective_user(delegate=user, delegator=approver_user, document=renewal):
                return True

    return False


@frappe.whitelist(methods=["GET"])
def get_renewal_doc(name: str):
    if not name:
        frappe.throw(_("name is required"))

    user = frappe.session.user

    frappe.flags.ignore_permissions = True
    try:
        renewal = frappe.get_doc("JH Property Rental Renewal", name)
    finally:
        frappe.flags.ignore_permissions = False

    if not _user_can_view_renewal(user, renewal):
        frappe.throw(_("Not permitted"), frappe.PermissionError)

    return {"doc": renewal.as_dict()}


@frappe.whitelist(methods=["GET"])
def get_renewal_attachment(renewal: str, file_url: str):
    """
    Stream one of a renewal's private supporting documents / contract file.

    Frappe's native file permission check delegates to the attached doc's
    own has_permission("read") - but controllers can only ever narrow down
    access from the DocType's baseline Role Permission grant, never add to
    it (see frappe.permissions.has_controller_permissions). Renewal
    approvers hold no baseline DocType-level read on
    "JH Property Rental Renewal" at all (they're authorized per-property,
    not via a Role), so /private/files/... 403s for them even once the
    File is correctly attached. Re-run this app's own authorization check
    instead and stream the bytes back directly.
    """
    if not renewal or not file_url:
        frappe.throw(_("renewal and file_url are required"))

    frappe.flags.ignore_permissions = True
    try:
        doc = frappe.get_doc("JH Property Rental Renewal", renewal)
    finally:
        frappe.flags.ignore_permissions = False

    if not _user_can_view_renewal(frappe.session.user, doc):
        raise frappe.PermissionError(_("Not permitted"))

    allowed_urls = {row.attachment for row in doc.get("supporting_documents", []) if row.attachment}
    if doc.renewed_contract_document:
        allowed_urls.add(doc.renewed_contract_document)

    if file_url not in allowed_urls:
        raise frappe.PermissionError(_("Not permitted"))

    file_name = frappe.db.get_value("File", {"file_url": file_url}, "name")
    if not file_name:
        frappe.throw(_("File not found"), frappe.DoesNotExistError)

    file_doc = frappe.get_doc("File", file_name)
    frappe.local.response.filename = file_doc.file_name or file_url.rsplit("/", 1)[-1]
    frappe.local.response.filecontent = file_doc.get_content()
    frappe.local.response.type = "download"
    frappe.local.response.display_content_as = "inline"


@frappe.whitelist(methods=["GET"])
def has_property_automation_role():
    user = frappe.session.user

    if user == "Administrator":
        return {"has_access": True}

    user_roles = set(frappe.get_roles(user))
    settings = frappe.get_single("JH Digitrack Settings")

    has_access = (
        "JH Digitrack Admin" in user_roles
        or "JH Property Department" in user_roles
        or "JH GL Team" in user_roles
        or "JH Licensing Team" in user_roles
        or user == settings.cfo_user
        or user == settings.md_user
        or user == settings.admin_hod_user
        or user == settings.fc_user
        or _is_property_approver(user)
    )

    if not has_access:
        for delegator in _get_standing_delegators(user):
            delegator_roles = set(frappe.get_roles(delegator))
            if (
                "JH Digitrack Admin" in delegator_roles
                or "JH Property Department" in delegator_roles
                or "JH GL Team" in delegator_roles
                or "JH Licensing Team" in delegator_roles
                or delegator == settings.cfo_user
                or delegator == settings.md_user
                or delegator == settings.admin_hod_user
                or delegator == settings.fc_user
                or _is_property_approver(delegator)
            ):
                has_access = True
                break

    if not has_access and _get_visible_adhoc_renewals(user):
        has_access = True

    return {"has_access": has_access}


@frappe.whitelist(methods=["GET"])
def has_property_automation_nav_access():
    user = frappe.session.user

    if user == "Administrator":
        return {"has_access": True}

    user_roles = set(frappe.get_roles(user))
    settings = frappe.get_single("JH Digitrack Settings")

    has_access = (
        "JH Digitrack Admin" in user_roles
        or "JH Property Department" in user_roles
        or "JH GL Team" in user_roles
        or "JH Licensing Team" in user_roles
        or user == settings.cfo_user
        or user == settings.md_user
        or user == settings.admin_hod_user
        or user == settings.fc_user
        or _is_property_approver(user)
    )

    if not has_access:
        for delegator in _get_standing_delegators(user):
            delegator_roles = set(frappe.get_roles(delegator))
            if (
                "JH Digitrack Admin" in delegator_roles
                or "JH Property Department" in delegator_roles
                or "JH GL Team" in delegator_roles
                or "JH Licensing Team" in delegator_roles
                or delegator == settings.cfo_user
                or delegator == settings.md_user
                or delegator == settings.admin_hod_user
                or delegator == settings.fc_user
                or _is_property_approver(delegator)
            ):
                has_access = True
                break

    if not has_access and _get_visible_adhoc_renewals(user):
        has_access = True

    return {"has_access": has_access}


@frappe.whitelist(methods=["GET"])
def get_logged_in_property_user():
    user = frappe.session.user
    user_roles = set(frappe.get_roles(user))
    settings = frappe.get_single("JH Digitrack Settings")
    is_administrator = user == "Administrator"
    is_module_admin   = is_administrator or "JH Digitrack Admin" in user_roles
    is_cfo            = is_administrator or user == settings.cfo_user
    is_md             = is_administrator or user == settings.md_user
    is_admin_hod      = is_administrator or user == settings.admin_hod_user
    is_fc             = is_administrator or user == settings.fc_user
    has_property_dept_role = is_administrator or "JH Property Department" in user_roles
    has_gl_team_role  = is_administrator or "JH GL Team" in user_roles
    is_licensing      = is_administrator or "JH Licensing Team" in user_roles

    is_approver = _is_property_approver(user)
    is_approver_1 = is_approver
    is_approver_2 = is_approver
    is_approver_3 = is_approver
    has_adhoc_delegation = bool(_get_adhoc_delegated_renewals(user))
    has_visible_adhoc_renewal = bool(_get_visible_adhoc_renewals(user))

    has_standing_delegation = False
    if not is_administrator:
        for delegator in _get_standing_delegators(user):
            has_standing_delegation = True
            delegator_roles = set(frappe.get_roles(delegator))
            if not is_module_admin and "JH Digitrack Admin" in delegator_roles:
                is_module_admin = True
            if not is_cfo and delegator == settings.cfo_user:
                is_cfo = True
            if not is_md and delegator == settings.md_user:
                is_md = True
            if not is_admin_hod and delegator == settings.admin_hod_user:
                is_admin_hod = True
            if not is_fc and delegator == settings.fc_user:
                is_fc = True
            if not has_property_dept_role and "JH Property Department" in delegator_roles:
                has_property_dept_role = True
            if not has_gl_team_role and "JH GL Team" in delegator_roles:
                has_gl_team_role = True
            if not is_licensing and "JH Licensing Team" in delegator_roles:
                is_licensing = True
            if not is_approver and _is_property_approver(delegator):
                is_approver = True
                is_approver_1 = True
                is_approver_2 = True
                is_approver_3 = True

    return {
        "user": user,
        "has_property_access": (
            is_module_admin or has_property_dept_role or has_gl_team_role
            or is_licensing or is_cfo or is_md or is_admin_hod or is_fc
            or is_approver or has_adhoc_delegation or has_standing_delegation
        ),
        "has_property_dept_role": has_property_dept_role,
        "has_gl_team_role": has_gl_team_role,
        "is_module_admin": is_module_admin,
        "is_cfo": is_cfo,
        "is_md": is_md,
        "is_admin_hod": is_admin_hod,
        "is_fc": is_fc,
        "is_licensing": is_licensing,
        "is_approver": is_approver,
        "is_approver_1": is_approver_1,
        "is_approver_2": is_approver_2,
        "is_approver_3": is_approver_3,
        "has_adhoc_delegation": has_adhoc_delegation,
        "has_standing_delegation": has_standing_delegation,
        "has_visible_adhoc_renewal": has_visible_adhoc_renewal,
        "roles": sorted(user_roles),
    }


def get_org_role_users():
    settings = frappe.get_single("JH Digitrack Settings")
    return {
        "cfo_user": settings.cfo_user,
        "md_user": settings.md_user,
        "admin_hod_user": settings.admin_hod_user,
        "fc_user": settings.fc_user,
    }


@frappe.whitelist(methods=["GET"])
def get_property_types():
    meta = frappe.get_meta("JH Property Master")
    field = next((f for f in meta.fields if f.fieldname == "type_of_property"), None)
    if not field or not field.options:
        return {"property_types": []}
    return {"property_types": [opt for opt in field.options.split("\n") if opt.strip()]}


@frappe.whitelist(methods=["GET"])
def get_lease_type_options():
    meta = frappe.get_meta("JH Property Master")
    field = next((f for f in meta.fields if f.fieldname == "lease_type"), None)
    if not field or not field.options:
        return {"lease_type_options": []}
    return {"lease_type_options": [opt for opt in field.options.split("\n") if opt.strip()]}


@frappe.whitelist(methods=["GET"])
def get_property_status_options():
    meta = frappe.get_meta("JH Property Master")
    field = next((f for f in meta.fields if f.fieldname == "property_status"), None)
    if not field or not field.options:
        return {"property_status_options": []}
    return {"property_status_options": [opt for opt in field.options.split("\n") if opt.strip()]}
 
 
 

@frappe.whitelist(methods=["GET"])
def get_payment_schedule_options():
    meta = frappe.get_meta("JH Property Rental Renewal")
    field = next((f for f in meta.fields if f.fieldname == "payment_schedule"), None)
    if not field or not field.options:
        return {"payment_schedule_options": []}
    return {"payment_schedule_options": [opt for opt in field.options.split("\n") if opt.strip()]}


def _get_effective_roles(user, renewal=None):
    """
    Returns all workflow roles the user can act as, including via delegation.
    Returns: (roles_set, behalf_map)
    """
    if user == "Administrator":
        return {"Administrator"}, {}

    user_roles = set(frappe.get_roles(user))
    matches = set()
    behalf_map = {}
    org = get_org_role_users()
    cfo_user      = org.get("cfo_user")
    md_user       = org.get("md_user")
    admin_hod_user = org.get("admin_hod_user")
    fc_user       = org.get("fc_user")

    from jh_digitrack.api.helpers.delegation import resolve_effective_user

    def add_frappe_role_match(frappe_role, workflow_role):
        if frappe_role in user_roles:
            matches.add(workflow_role)
            return
        for delegator in _get_role_match_candidates(user, renewal):
            if frappe_role not in set(frappe.get_roles(delegator)):
                continue
            if resolve_effective_user(delegate=user, delegator=delegator, document=renewal):
                matches.add(workflow_role)
                behalf_map[workflow_role] = delegator
                return

    add_frappe_role_match("JH Digitrack Admin", "module_admin")
    add_frappe_role_match("JH Property Department", "property_dept")
    add_frappe_role_match("JH GL Team", "gl_team")
    add_frappe_role_match("JH Licensing Team", "licensing")

    def add_settings_role_match(settings_user, workflow_role):
        if user == settings_user:
            matches.add(workflow_role)
        elif settings_user and resolve_effective_user(delegate=user, delegator=settings_user, document=renewal):
            matches.add(workflow_role)
            behalf_map[workflow_role] = settings_user

    add_settings_role_match(cfo_user, "cfo")
    add_settings_role_match(md_user, "md")
    add_settings_role_match(admin_hod_user, "admin_hod")
    add_settings_role_match(fc_user, "fc")

    # Dynamic per-property approver roles
    if renewal and renewal.property:
        approvers = _get_property_approvers_list(renewal.property)
        for i, approver_user in enumerate(approvers):
            role_key = f"approver_{i + 1}"
            if user == approver_user:
                matches.add(role_key)
            elif approver_user and resolve_effective_user(delegate=user, delegator=approver_user, document=renewal):
                matches.add(role_key)
                behalf_map[role_key] = approver_user

    return matches, behalf_map


@frappe.whitelist(methods=["GET"])
def whoami(renewal_id: str = None, is_new: bool = False):
    user = frappe.session.user

    if user == "Administrator":
        return {"role": "Administrator"}

    is_new = bool(cint(is_new))

    if is_new:
        matches, behalf_map = _get_effective_roles(user)
        for role in ROLE_PRIORITY:
            if role in matches:
                return {"role": role, "on_behalf_of": behalf_map.get(role)}
        frappe.throw(_("You are not allowed to access property renewal workflow."))

    if not renewal_id:
        frappe.throw(_("renewal_id is required when is_new is false"))

    frappe.flags.ignore_permissions = True
    try:
        renewal = frappe.get_doc("JH Property Rental Renewal", renewal_id)
    finally:
        frappe.flags.ignore_permissions = False

    matches, behalf_map = _get_effective_roles(user, renewal)
    current_state = renewal.workflow_state or "Draft"

    state_role_priority = {
        "Draft":                  ["licensing", "property_dept", "module_admin"],
        "Pending Approver 1":     ["approver_1", "module_admin"],
        "Pending Approver 2":     ["approver_2", "module_admin"],
        "Pending Approver 3":     ["approver_3", "module_admin"],
        "Pending Approver 4":     ["approver_4", "module_admin"],
        "Pending Approver 5":     ["approver_5", "module_admin"],
        "Pending Approver 6":     ["approver_6", "module_admin"],
        "Pending Cheque Details": ["property_dept", "module_admin"],
        "Pending Admin HOD":      ["admin_hod", "module_admin"],
        "Pending FC":             ["fc", "module_admin"],
        "Pending CFO":            ["cfo", "module_admin"],
        "Pending MD":             ["md", "module_admin"],
        "Pending Property PO":    ["property_dept", "module_admin"],
        "Pending MIRO":           ["gl_team", "module_admin"],
    }

    priority_roles = state_role_priority.get(current_state, ROLE_PRIORITY)
    for role in priority_roles:
        if role in matches:
            return {"role": role, "on_behalf_of": behalf_map.get(role)}

    frappe.throw(_("You are not allowed to access property renewal workflow."))


def get_user_workflow_roles(renewal):
    roles, _ = _get_effective_roles(frappe.session.user, renewal)
    return roles


def get_permitted_actions(renewal):
    current_state = renewal.workflow_state or "Draft"
    user_workflow_roles = get_user_workflow_roles(renewal)
    allowed_roles = STATE_ROLE_MAP.get(current_state, set())

    if not user_workflow_roles.intersection(allowed_roles):
        return []

    actions = []
    if current_state in WORKFLOW_TRANSITIONS.get("submit", {}):
        actions.append("submit")
    if current_state in WORKFLOW_TRANSITIONS.get("approve", {}):
        actions.append("approve")
    if current_state in SENDBACK_TRANSITIONS:
        actions.append("sendback")
    if current_state in WORKFLOW_TRANSITIONS.get("withdraw", {}):
        actions.append("withdraw")
    return actions
 
 
@frappe.whitelist(methods=["GET"])
def get_allowed_actions(renewal_id: str):
    if not renewal_id:
        frappe.throw(_("renewal_id is required"))

    frappe.flags.ignore_permissions = True
    try:
        renewal = frappe.get_doc("JH Property Rental Renewal", renewal_id)
    finally:
        frappe.flags.ignore_permissions = False

    allowed_actions = get_permitted_actions(renewal)
    valid_sendback = _get_valid_sendback_options(renewal, renewal.workflow_state or "Draft")

    return {
        "actions": allowed_actions,
        "sendback_options": list(valid_sendback),
    }


@frappe.whitelist(methods=["GET"])
def get_renewal_role(renewal_id: str):
    if not renewal_id:
        frappe.throw(_("renewal_id is required"))

    try:
        result = whoami(renewal_id=renewal_id, is_new=False)
    except (frappe.PermissionError, frappe.exceptions.ValidationError):
        user = frappe.session.user

        if renewal_id in _get_visible_adhoc_renewals(user):
            return {"role": "adhoc_viewer", "actions": [], "sendback_options": []}

        ctx = _get_property_user_context()
        has_any_access = (
            ctx["is_admin"] or ctx["is_md"] or ctx["is_cfo"]
            or ctx["is_admin_hod"] or ctx["is_fc"]
            or ctx["has_property_dept"] or ctx["has_gl_team"] or ctx["is_licensing"]
        )
        if not has_any_access:
            renewal_property = frappe.db.get_value(
                "JH Property Rental Renewal", renewal_id, "property",
                ignore_permissions=True,
            )
            if renewal_property and renewal_property in _get_approver_properties(user):
                has_any_access = True

        if has_any_access:
            return {"role": "viewer", "actions": [], "sendback_options": []}

        raise

    frappe.flags.ignore_permissions = True
    try:
        renewal = frappe.get_doc("JH Property Rental Renewal", renewal_id)
    finally:
        frappe.flags.ignore_permissions = False

    allowed_actions = get_permitted_actions(renewal)
    valid_sendback = _get_valid_sendback_options(renewal, renewal.workflow_state or "Draft")
    result["actions"] = allowed_actions
    result["sendback_options"] = list(valid_sendback) if allowed_actions else []
    return result


def _get_property_info(renewal):
    """(property_info, property_type_label) for a renewal's property, used by the notification emails."""
    property_info = frappe._dict()
    if renewal.property:
        property_info = frappe.db.get_value(
            "JH Property Master", renewal.property,
            ["property_name", "business_used", "type_of_property", "other_property_type"],
            as_dict=True,
        ) or frappe._dict()

    property_type_label = (
        property_info.other_property_type
        if property_info.type_of_property == "Other" and property_info.other_property_type
        else property_info.type_of_property
    )
    return property_info, property_type_label


ACTION_LABELS = {"approve": "approved", "sendback": "sent back", "reject": "rejected", "submit": "submitted"}


def _display_name(user):
    """Name for emails, from JH User Master (User.full_name carries the employee ID, e.g. "Sameer Kunhu Mohamed - 1002")."""
    if not user:
        return ""
    return (
        frappe.db.get_value("JH User Master", {"user": user}, "full_name")
        or frappe.db.get_value("JH User Master", {"email": user}, "full_name")
        or frappe.db.get_value("User", user, "full_name")
        or user
    )


def _md_email_context(renewal, actor=None, action=None):
    """Variables passed to the MD JH Email Templates (listed on each template's Available Variables)."""
    from jh_digitrack.api.helpers.property_email import get_workflow_assigned_label

    esc = frappe.utils.escape_html
    property_info, property_type_label = _get_property_info(renewal)
    md_user = frappe.db.get_single_value("JH Digitrack Settings", "md_user")

    def _date(value):
        return frappe.utils.getdate(value).strftime("%d.%m.%Y") if value else "—"

    def _money(value):
        return frappe.utils.fmt_money(value) if value else "—"

    return {
        "md_name": esc(_display_name(md_user) or "Sir"),
        "renewal_name": esc(renewal.name),
        "renewal_label": esc(get_workflow_assigned_label(renewal, property_info.business_used, property_type_label)),
        "property_name": esc(property_info.property_name or renewal.property or "—"),
        "business_used": esc(property_info.business_used or "—"),
        "property_type": esc(property_type_label or renewal.property_type or "—"),
        "division": esc(renewal.division or "—"),
        "location": esc(renewal.location or "—"),
        "landlord": esc(renewal.landlord or "—"),
        "renewal_from": _date(renewal.renewal_from),
        "renewal_to": _date(renewal.renewal_to),
        "current_rent": _money(renewal.current_rent),
        "proposed_rent": _money(renewal.proposed_rent),
        "rent_change": _money(renewal.rent_change),
        "rent_change_percent": f"{flt(renewal.rent_change_percent):.2f}",
        "actor_name": esc(_display_name(actor) or "—"),
        "action_label": ACTION_LABELS.get(action, f"{action}d" if action else "updated"),
        "digitrack_url": frappe.utils.get_url("/jh-digitrack"),
    }


def notify_md(renewal):
    """FYI to the MD when the CFO approves a renewal whose rent change is ≤ 5% (no MD approval needed)."""
    settings = frappe.get_single("JH Digitrack Settings")

    if not settings.md_user:
        frappe.logger().warning("MD user not set. Skipping email.")
        return

    send_template_email(
        MD_FYI_TEMPLATE,
        _md_email_context(renewal, actor=frappe.session.user, action="approve"),
        source_document="Property MD FYI Notification",
        recipients=[settings.md_user],
    )


def _notify_renewal_completed(renewal):
    """Email the Property Department once GL Team completes MIRO and the renewal is fully closed."""
    from jh_digitrack.api.helpers.property_email import generate_property_notification_email

    recipients = frappe.get_all(
        "Has Role",
        filters={"role": "JH Property Department", "parenttype": "User"},
        pluck="parent",
    )
    if not recipients:
        return

    property_name = (
        frappe.db.get_value("JH Property Master", renewal.property, "property_name")
        if renewal.property else None
    ) or renewal.property or "—"

    message = generate_property_notification_email(
        type="renewal_completed",
        context={"renewal": renewal, "property_name": property_name},
    )

    send_notification_email(
        source_document="Property Renewal Completed Notification",
        recipients=recipients,
        subject=f"Property Renewed - {property_name} ({renewal.name})",
        message=message,
    )


def _notify_step_assignee(renewal, action, actor):
    """Email whoever is responsible for the renewal's new workflow_state right away."""
    from jh_digitrack.api.helpers.property_email import generate_property_notification_email, get_workflow_assigned_label
    from jh_digitrack.api.property_notifications import _resolve_step_assignee

    assignee = _resolve_step_assignee(renewal)
    if not assignee:
        return

    recipients = assignee if isinstance(assignee, list) else [assignee]

    if renewal.workflow_state == "Pending MD":
        # MD approval request: subject/body come from the JH Email Template
        send_template_email(
            MD_APPROVAL_TEMPLATE,
            _md_email_context(renewal, actor=actor, action=action),
            source_document="Property Workflow Next Step Notification",
            recipients=recipients,
        )
        return

    actor_name = _display_name(actor) or actor
    property_info, property_type_label = _get_property_info(renewal)

    subject = get_workflow_assigned_label(renewal, property_info.business_used, property_type_label)
    message = generate_property_notification_email(
        type="workflow_assigned",
        context={
            "renewal": renewal,
            "actor": actor_name,
            "action": action,
            "business_used": property_info.business_used,
            "property_name": property_info.property_name,
            "property_type_label": property_type_label,
        },
    )

    send_notification_email(
        source_document="Property Workflow Next Step Notification",
        recipients=recipients,
        subject=subject,
        message=message,
    )


def update_property_master_renewal_date(renewal):
    if renewal.workflow_state != "Completed" or not renewal.property or not renewal.renewal_to:
        return

    area, staff = frappe.db.get_value(
        "JH Property Master", renewal.property, ["area_sqftmtr", "staff_allocated"]
    )
    proposed_rent = flt(renewal.proposed_rent)
    area = flt(area)
    staff = flt(staff)

    updates = {
        "renewal_date": renewal.renewal_to,
        "current_rent": renewal.proposed_rent,
        "per_sq_ft_rate": round(proposed_rent / area, 2) if area > 0 else None,
        "per_staff_rent": round(proposed_rent / 12 / staff, 2) if staff > 0 else None,
    }

    frappe.db.set_value("JH Property Master", renewal.property, updates)


@frappe.whitelist(methods=["GET"])
def get_division_gm(division: str = None, property: str = None, renewal_id: str = None):
    if not any([division, property, renewal_id]):
        frappe.throw(_("One of division, property, or renewal_id is required"))

    resolved_division = division

    if not resolved_division and property:
        resolved_division = frappe.db.get_value("JH Property Master", property, "division_used")

    if not resolved_division and renewal_id:
        renewal_data = frappe.db.get_value(
            "JH Property Rental Renewal", renewal_id,
            ["division", "property"], as_dict=True,
        ) or frappe._dict()
        resolved_division = renewal_data.division
        if not resolved_division and renewal_data.property:
            resolved_division = frappe.db.get_value("JH Property Master", renewal_data.property, "division_used")

    if not resolved_division:
        frappe.throw(_("Division could not be resolved"))

    gm_user = frappe.db.get_value("JH Division Master", resolved_division, "division_gm")

    return {"division": resolved_division, "gm_user": gm_user}


@frappe.whitelist(methods=["GET"])
def get_divisions_by_business(business: str = None):
    """Return divisions filtered by business. If no business supplied, return all divisions."""
    filters = {}
    if business:
        filters["business"] = business

    divisions = frappe.db.get_all(
        "JH Division Master",
        filters=filters,
        fields=["name", "division_name", "business"],
        order_by="name asc",
    )
    return {"divisions": divisions}


@frappe.whitelist(methods=["GET"])
def get_property_divisions():
    """Return business/division selection rows used by Property Master.

    JH Property Business holds one row per business, with its divisions stored
    in the JH Property Division child table (a business can have many divisions).
    """
    businesses = frappe.get_all(
        "JH Property Business",
        fields=["name", "business_used"],
        ignore_permissions=True,
    )
    if not businesses:
        return {"property_divisions": []}

    business_names = {b["name"]: b["business_used"] for b in businesses}
    division_rows = frappe.get_all(
        "JH Property Division",
        filters={"parenttype": "JH Property Business", "parent": ["in", list(business_names)]},
        fields=["parent", "division_used"],
        ignore_permissions=True,
    )

    rows = [
        {"business_used": business_names.get(row["parent"]), "division_used": row["division_used"]}
        for row in division_rows
    ]
    rows.sort(key=lambda r: (r["business_used"] or "", r["division_used"] or ""))
    return {"property_divisions": rows}


@frappe.whitelist(methods=["GET"])
def get_my_pending_renewals():
    """Return renewals where the logged-in user is the next actor, delegation-aware."""
    user = frappe.session.user

    try:
        user_roles = set(frappe.get_roles(user) or [])
        org = get_org_role_users()
        cfo_user       = org.get("cfo_user")
        md_user        = org.get("md_user")
        admin_hod_user = org.get("admin_hod_user")
        fc_user        = org.get("fc_user")

        is_admin = user == "Administrator" or "JH Digitrack Admin" in user_roles

        RENEWAL_FIELDS = [
            "name", "property", "current_rent", "proposed_rent", "rent_change_percent",
            "renewal_from", "renewal_to", "division", "workflow_state", "modified",
        ]

        if is_admin:
            renewals = frappe.get_all(
                "JH Property Rental Renewal",
                filters={"workflow_state": ["not in", ["Completed", "Withdrawn"]]},
                fields=RENEWAL_FIELDS,
                order_by="modified desc",
                ignore_permissions=True,
            )
            return {"renewals": _attach_approver_names(renewals)}

        seen = set()
        results = []

        def _add_rows(filters):
            rows = frappe.get_all(
                "JH Property Rental Renewal",
                filters=filters,
                fields=RENEWAL_FIELDS,
                order_by="modified desc",
                ignore_permissions=True,
            )
            for row in rows:
                if row.get("name") and row["name"] not in seen:
                    seen.add(row["name"])
                    results.append(row)

        def _fetch_for_actor(actor, actor_roles):
            if "JH Property Department" in actor_roles or "JH Licensing Team" in actor_roles:
                _add_rows({"workflow_state": "Draft"})
                _add_rows({"workflow_state": "Pending Cheque Details"})
                _add_rows({"workflow_state": "Pending Property PO"})

            if "JH GL Team" in actor_roles:
                _add_rows({"workflow_state": "Pending MIRO"})

            if actor == cfo_user:
                _add_rows({"workflow_state": "Pending CFO"})

            if actor == md_user:
                _add_rows({"workflow_state": "Pending MD"})

            if actor == admin_hod_user:
                _add_rows({"workflow_state": "Pending Admin HOD"})

            if actor == fc_user:
                _add_rows({"workflow_state": "Pending FC"})

            # Approver properties: position is the actor's index in each
            # property's approver list sorted by `order` (same logic as
            # _get_effective_roles), not the raw `order` value itself — child
            # rows aren't renumbered when an earlier approver is removed, so
            # `order` can have gaps and no longer match the actor's real turn.
            approver_properties = frappe.get_all(
                "JH Property Approver",
                filters={"approver": actor, "parenttype": "JH Property Master"},
                pluck="parent",
                distinct=True,
                ignore_permissions=True,
            )
            properties_by_position = {}
            for property_name in approver_properties:
                approvers = _get_property_approvers_list(property_name)
                if actor in approvers:
                    position = approvers.index(actor) + 1
                    properties_by_position.setdefault(position, []).append(property_name)

            for position, props in properties_by_position.items():
                _add_rows({"workflow_state": f"Pending Approver {position}", "property": ["in", props]})

        _fetch_for_actor(user, user_roles)

        for delegator in (_get_standing_delegators(user) or []):
            _fetch_for_actor(delegator, set(frappe.get_roles(delegator) or []))

        adhoc_renewals = _get_adhoc_delegated_renewals(user)
        if adhoc_renewals:
            adhoc_rows = frappe.get_all(
                "JH Property Rental Renewal",
                filters={
                    "name": ["in", adhoc_renewals],
                    "workflow_state": ["not in", ["Completed", "Withdrawn"]],
                },
                fields=RENEWAL_FIELDS,
                order_by="modified desc",
                ignore_permissions=True,
            )
            for row in adhoc_rows:
                if row.get("name") and row["name"] not in seen:
                    seen.add(row["name"])
                    results.append(row)

        return {"renewals": _attach_approver_names(results)}

    except Exception:
        frappe.log_error(frappe.get_traceback(), "get_my_pending_renewals Error")
        return {"renewals": []}


@frappe.whitelist(methods=["GET"])
def get_renewal_audit_trail(renewal_id: str):
    if not renewal_id:
        frappe.throw(_("renewal_id is required"))

    trail = frappe.get_all(
        "JH Property Renewal Audit",
        filters={"parent": renewal_id, "parenttype": "JH Property Rental Renewal"},
        fields=["user", "on_behalf_of", "role", "current_state", "changed_state", "action", "comments", "action_time"],
        order_by="action_time asc",
        ignore_permissions=True,
    )

    return {"audit_trail": trail}


@frappe.whitelist(methods=["GET"])
def calculate_rent_change_percent(current_rent=None, proposed_rent=None):
    current_rent = flt(current_rent)
    proposed_rent = flt(proposed_rent)

    if not current_rent:
        return {"rent_change_percent": 0}

    rent_change_percent = ((proposed_rent - current_rent) / current_rent) * 100
    return {"rent_change_percent": rent_change_percent}


def _validate_stage_fields(renewal):
    state = renewal.workflow_state

    if state == "Pending Cheque Details":
        if not renewal.cheque_details:
            frappe.throw(_("At least one cheque detail row is required."))
        required = {
            "cheque_type": _("Type of Cheque"),
            "cheque_date": _("Date"),
            # "payee": _("Payee"),
        }
        for i, row in enumerate(renewal.cheque_details, start=1):
            missing = [label for field, label in required.items() if not row.get(field)]
            if missing:
                frappe.throw(_("Cheque row {0}: missing {1}").format(i, ", ".join(missing)))
            if not flt(row.get("cheque_amount")):
                frappe.throw(_("Cheque row {0}: Amount must be greater than zero.").format(i))

    elif state == "Pending Property PO":
        if not renewal.po_number:
            frappe.throw(_("PO Number is required."))

    elif state == "Pending MIRO":
        miro_rows = renewal.get("table_gfwd") or []
        if not miro_rows or not any((row.miro_number or "").strip() for row in miro_rows):
            frappe.throw(_("At least one MIRO Number is required."))


@frappe.whitelist(methods=["POST"])
def save_renewal_progress(
    renewal_id: str,
    cheque_details=None,
    po_number: str = None,
    miro_numbers=None,
    renewed_contract_document: str = None,
):
    if not renewal_id:
        frappe.throw(_("renewal_id is required"))

    frappe.flags.ignore_permissions = True
    try:
        renewal = frappe.get_doc("JH Property Rental Renewal", renewal_id)
    finally:
        frappe.flags.ignore_permissions = False

    current_state = renewal.workflow_state or "Draft"
    role = whoami(renewal_id=renewal_id, is_new=False).get("role")
    allowed_roles = STATE_ROLE_MAP.get(current_state, set())

    if current_state not in {"Pending Cheque Details", "Pending Property PO", "Pending MIRO"}:
        frappe.throw(_("Progress can only be saved in cheque, PO, or MIRO stages."))

    if role not in allowed_roles:
        frappe.throw(
            _("Role {0} is not allowed to update a renewal in state {1}").format(role, current_state)
        )

    renewal.flags.ignore_validate_update_after_submit = True

    if current_state == "Pending Cheque Details":
        import json as _json
        rows = cheque_details
        if isinstance(rows, str):
            rows = _json.loads(rows)
        if not rows:
            frappe.throw(_("At least one cheque detail row is required."))
        renewal.set("cheque_details", [])
        for row in rows:
            renewal.append("cheque_details", {
                "cheque_type":   row.get("cheque_type") or "",
                "cheque_amount": flt(row.get("cheque_amount")),
                "cheque_date":   row.get("cheque_date") or "",
                "payee":         row.get("payee") or "",
            })

    if current_state == "Pending Property PO":
        renewal.po_number = po_number or ""
        if renewed_contract_document:
            renewal.renewed_contract_document = renewed_contract_document

    if current_state == "Pending MIRO":
        import json as _json
        rows = miro_numbers
        if isinstance(rows, str):
            rows = _json.loads(rows)
        rows = rows or []
 
        values = [(row.get("miro_number") if isinstance(row, dict) else row) for row in rows]
        values = [(value or "").strip() for value in values]
        values = [value for value in values if value]
 
        if not values:
            frappe.throw(_("At least one MIRO Number is required."))
        if any(not value.isdigit() for value in values):
            frappe.throw(_("MIRO number must contain numbers only."))
 
        renewal.set("table_gfwd", [])
        for value in values:
            renewal.append("table_gfwd", {"miro_number": value})

    _validate_stage_fields(renewal)
    renewal.save(ignore_permissions=True)

    return {
        "name":                     renewal.name,
        "workflow_state":           renewal.workflow_state,
        "modified":                 renewal.modified,
        "po_number":                renewal.po_number,
        "miro_numbers":             [row.miro_number for row in renewal.get("table_gfwd", [])],
        "renewed_contract_document": renewal.renewed_contract_document,
    }


@frappe.whitelist(methods=["POST"])
def apply_workflow_action(
    renewal_id: str,
    action: str,
    target_state: str = None,
    comment: str = "",
    expected_state: str = None,
):
    if not renewal_id:
        frappe.throw(_("renewal_id is required"))

    action = (action or "").strip().lower()
    frappe.flags.ignore_permissions = True
    try:
        renewal = frappe.get_doc("JH Property Rental Renewal", renewal_id)
    finally:
        frappe.flags.ignore_permissions = False

    current_state = renewal.workflow_state or "Draft"
    if expected_state and expected_state != current_state:
        frappe.throw(
            _("This renewal has already moved from {0} to {1}. Please refresh before taking action.")
            .format(expected_state, current_state)
        )

    whoami_result = whoami(renewal_id=renewal_id, is_new=False)
    role = whoami_result.get("role")
    on_behalf_of = whoami_result.get("on_behalf_of")

    if action == "sendback":
        valid_targets = _get_valid_sendback_options(renewal, current_state)
        if target_state not in valid_targets:
            frappe.throw(_("Invalid target state {0} for sendback from {1}").format(target_state, current_state))
        sendback_transition = WORKFLOW_TRANSITIONS["sendback"].get(current_state)
        if not sendback_transition or role not in sendback_transition["roles"]:
            frappe.throw(_("Role {0} is not allowed to send back from state {1}").format(role, current_state))
        next_state = target_state
        if not comment:
            frappe.throw(_("Comment is required for sendback"))
    else:
        if action not in WORKFLOW_TRANSITIONS:
            frappe.throw(_("Unsupported workflow action: {0}").format(action))
        transition = WORKFLOW_TRANSITIONS[action].get(current_state)
        if not transition:
            frappe.throw(_("Action {0} is not allowed when workflow state is {1}").format(action, current_state))
        if role not in transition["roles"]:
            frappe.throw(_("Role {0} is not allowed to {1} a renewal in state {2}").format(role, action, current_state))
        if not comment:
            frappe.throw(_("Comment is required"))
        next_state = transition["next_state"]

        # Dynamic next_state for Approvers 1-5 (advance to next approver or Cheque Details)
        if action == "approve" and current_state.startswith("Pending Approver "):
            try:
                idx = int(current_state.split("Pending Approver ")[1])
            except (IndexError, ValueError):
                idx = 0
            if 1 <= idx <= 5:
                approvers = _get_property_approvers_list(renewal.property)
                next_state = f"Pending Approver {idx + 1}" if len(approvers) >= idx + 1 else "Pending Cheque Details"

        # Dynamic next_state for Cheque Details sendback (go to last active approver)
        elif action == "sendback" and current_state == "Pending Cheque Details":
            approvers = _get_property_approvers_list(renewal.property)
            n = len(approvers)
            next_state = f"Pending Approver {n}" if n >= 1 else "Draft"

        # CFO approval: conditional on rent change
        elif current_state == "Pending CFO" and action == "approve":
            current_rent = flt(renewal.current_rent)
            proposed_rent = flt(renewal.proposed_rent)
            rent_change_percent = ((proposed_rent - current_rent) / current_rent) * 100 if current_rent else 0
            if rent_change_percent > 5:
                next_state = "Pending MD"
            else:
                next_state = "Pending Property PO"
                notify_md(renewal)

        if action == "approve" and current_state in {"Pending Cheque Details", "Pending Property PO", "Pending MIRO"}:
            _validate_stage_fields(renewal)

    audit_comment = comment
    if on_behalf_of:
        delegate_name = frappe.db.get_value("User", frappe.session.user, "full_name") or frappe.session.user
        delegator_name = frappe.db.get_value("User", on_behalf_of, "full_name") or on_behalf_of
        delegation_note = f"{action.title()} by {delegate_name} on behalf of {delegator_name}"
        audit_comment = f"{delegation_note}\n{comment}".strip() if comment else delegation_note

    renewal.append(
        "audit_trail",
        {
            "user":          frappe.session.user,
            "on_behalf_of":  on_behalf_of,
            "role":          role,
            "current_state": current_state,
            "changed_state": next_state,
            "action":        action.title(),
            "comments":      audit_comment,
            "action_time":   frappe.utils.now_datetime(),
        },
    )
    renewal.flags.ignore_validate_update_after_submit = True
    renewal.workflow_state = next_state
    renewal.step_entered_on = frappe.utils.now_datetime()
    renewal.last_tat_notification = None
    renewal.save(ignore_permissions=True)
    update_property_master_renewal_date(renewal)
    if current_state == "Pending MIRO" and next_state == "Completed":
        _notify_renewal_completed(renewal)
    else:
        _notify_step_assignee(renewal, action, frappe.session.user)

    from jh_digitrack.api.helpers.delegation import expire_adhoc_delegations_for_document
    expire_adhoc_delegations_for_document(renewal)

    return {
        "name":           renewal.name,
        "role":           role,
        "previous_state": current_state,
        "workflow_state": renewal.workflow_state,
    }


@frappe.whitelist(methods=["GET"])
def get_renewal_pipeline_counts():
    ctx = _get_property_user_context()
    user = ctx["user"]

    has_full_access = (
        ctx["is_admin"] or ctx["is_md"] or ctx["is_cfo"]
        or ctx["is_admin_hod"] or ctx["is_fc"]
        or ctx["has_property_dept"] or ctx["has_gl_team"] or ctx["is_licensing"]
    )

    STATES = [
        ("draft",                  "Draft"),
        ("pending_approver_1",     "Pending Approver 1"),
        ("pending_approver_2",     "Pending Approver 2"),
        ("pending_approver_3",     "Pending Approver 3"),
        ("pending_approver_4",     "Pending Approver 4"),
        ("pending_approver_5",     "Pending Approver 5"),
        ("pending_approver_6",     "Pending Approver 6"),
        ("pending_cheque_details", "Pending Cheque Details"),
        ("pending_admin_hod",      "Pending Admin HOD"),
        ("pending_fc",             "Pending FC"),
        ("pending_cfo",            "Pending CFO"),
        ("pending_md",             "Pending MD"),
        ("pending_property_po",    "Pending Property PO"),
        ("pending_miro",           "Pending MIRO"),
        ("completed",              "Completed"),
        ("withdrawn",              "Withdrawn"),
    ]

    counts = {key: 0 for key, _ in STATES}

    if has_full_access:
        rows = frappe.get_all("JH Property Rental Renewal", fields=["workflow_state"], ignore_permissions=True)
        state_map = {label: key for key, label in STATES}
        for row in rows:
            key = state_map.get(row["workflow_state"])
            if key:
                counts[key] += 1
    else:
        approver_props = _get_approver_properties(user)
        adhoc_renewals = _get_visible_adhoc_renewals(user)
        if not approver_props and not adhoc_renewals:
            return counts

        seen = set()
        rows = []
        if approver_props:
            rows += frappe.get_all(
                "JH Property Rental Renewal",
                filters={"property": ["in", approver_props]},
                fields=["name", "workflow_state"],
                ignore_permissions=True,
            )
        if adhoc_renewals:
            rows += frappe.get_all(
                "JH Property Rental Renewal",
                filters={"name": ["in", adhoc_renewals]},
                fields=["name", "workflow_state"],
                ignore_permissions=True,
            )

        state_map = {label: key for key, label in STATES}
        for row in rows:
            if row["name"] in seen:
                continue
            seen.add(row["name"])
            key = state_map.get(row["workflow_state"])
            if key:
                counts[key] += 1

    return counts


# @frappe.whitelist(methods=["GET"])
# def get_bank_accounts():
#     accounts = frappe.get_all(
#         "JH Bank Account",
#         filters={"is_active": 1},
#         fields=["bank_name"],
#         order_by="bank_name asc",
#         ignore_permissions=True,
#     )
#     return {"bank_accounts": [a.bank_name for a in accounts]}


@frappe.whitelist(methods=["GET"])
def get_cheque_types():
    meta = frappe.get_meta("JH Property Cheque Detail")
    field = next((f for f in meta.fields if f.fieldname == "cheque_type"), None)
    if not field or not field.options:
        return {"cheque_types": []}
    return {"cheque_types": [opt for opt in field.options.split("\n") if opt.strip()]}
