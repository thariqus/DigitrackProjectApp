import base64
import html
import json
import re
from io import BytesIO
from typing import Any

import frappe
from frappe.utils import cint, escape_html, get_datetime, getdate, now_datetime, nowdate, strip_html, validate_email_address
from openpyxl import Workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter

from jh_digitrack.api.helpers.email import send_notification_email, send_template_email
from jh_digitrack.jh_digitrack.doctype.jh_project_item.jh_project_item import get_workflow_state

# JH Email Template used by the Email Item participants dialog.
ITEM_EMAIL_TEMPLATE = "Project Item Email"
# JH Email Template sent to an Item's assignees when the Item is created, and
# to participants added to an existing Item later (added_by_name is set then).
ITEM_ASSIGNED_TEMPLATE = "Project Item Assigned"
# JH Email Template sent to an Item's assignees on the day the Item is due.
ITEM_DUE_TODAY_TEMPLATE = "Project Item Due Today"

SEVERITY_PRIORITY = {"Critical": 1, "High": 2, "Medium": 3, "Low": 4}
# Set by the system, so a change to them is not a user edit.
SYSTEM_FIELDS = {"created_by", "created_at", "deleted_at", "deleted_by", "item_number"}


@frappe.whitelist(methods=["POST"])
def soft_delete_item(name: str):
    """Mark an Item deleted while preserving its audit trail and attachments."""
    item = frappe.get_doc("JH Project Item", name)
    item.check_permission("write")
    if item.deleted_at:
        frappe.throw("This Item is already deleted")
    if _has_edits(item.name):
        frappe.throw("This Item has been edited, so it cannot be deleted")

    item.deleted_at = now_datetime()
    item.deleted_by = frappe.session.user
    item.save()
    return {"name": item.name, "deleted_at": item.deleted_at, "deleted_by": item.deleted_by}


@frappe.whitelist(methods=["GET"])
def get_project_tabs() -> dict[str, Any]:
    """Project names for the My Projects tab (editable) and the My Team
    Projects tab (view only: team members' Projects the user is not on)."""
    from jh_digitrack.permissions import is_project_admin, project_scope

    scope = project_scope()
    return {"is_admin": is_project_admin(), "my": sorted(scope["my"]), "team": sorted(scope["team"])}


@frappe.whitelist(methods=["GET"])
def get_project_item_audit(project_id: str) -> list[dict[str, Any]]:
    frappe.has_permission(doctype="JH Project", ptype="read", doc=project_id, throw=True)

    items = frappe.get_list(
        "JH Project Item",
        filters={"project": project_id},
        fields=["name", "item_description", "created_by", "created_at", "owner", "creation", "deleted_at", "deleted_by"],
        limit_page_length=5000,
    )
    item_names = [item.name for item in items]
    if not item_names:
        return []

    audit = []
    items_by_name = {item.name: item for item in items}
    for item in items:
        audit.append({
            "item_id": item.name,
            "item_description": item.item_description,
            "event": "Item created",
            "user": item.created_by or item.owner,
            "timestamp": item.created_at or item.creation,
            "changes": [],
        })
        if item.deleted_at:
            audit.append({
                "item_id": item.name,
                "item_description": item.item_description,
                "event": "Item deleted",
                "user": item.deleted_by,
                "timestamp": item.deleted_at,
                "changes": [],
            })

    # Version is an internal, System Manager-only DocType. Access its rows only
    # after resolving the caller's readable Item records above, and restrict the
    # query to those exact document names.
    versions = frappe.get_all(
        "Version",
        filters={"ref_doctype": "JH Project Item", "docname": ["in", item_names]},
        fields=["docname", "owner", "creation", "data"],
        order_by="creation desc",
        limit_page_length=5000,
    )
    field_labels = {field.fieldname: field.label for field in frappe.get_meta("JH Project Item").fields}
    employee_names = {}
    for version in versions:
        try:
            data = json.loads(version.data or "{}")
        except (TypeError, ValueError):
            continue
        changes = _version_changes(data, field_labels, employee_names)
        if not changes:
            continue
        item = items_by_name[version.docname]
        audit.append({
            "item_id": version.docname,
            "item_description": item.item_description,
            "event": "Item edited",
            "user": version.owner,
            "timestamp": version.creation,
            "changes": changes,
        })

    audit.sort(key=lambda entry: entry["timestamp"] or "", reverse=True)
    return audit[:5000]


@frappe.whitelist(methods=["POST"])
def download_project_items_excel(project_id: str, item_names: list[str] | str) -> dict[str, str]:
    """Styled Excel of a Project's Items, in the order the user sees them.

    item_names is the filtered and sorted list from the Items page, so the file
    matches the screen. Items the user cannot read, or that belong to another
    Project, are left out. Returns the file as base64 for the browser to save.
    """
    frappe.has_permission(doctype="JH Project", ptype="read", doc=project_id, throw=True)
    item_names = frappe.parse_json(item_names) if isinstance(item_names, str) else item_names
    if not isinstance(item_names, list) or any(not isinstance(name, str) for name in item_names):
        frappe.throw("Invalid Item list")
    item_names = list(dict.fromkeys(item_names))[:5000]

    project = frappe.get_doc("JH Project", project_id)
    items = frappe.get_list(
        "JH Project Item",
        filters={"project": project_id, "name": ["in", item_names or [""]]},
        fields=[
            "name", "item_description", "requirement_or_defect", "due_date", "revised_due_date",
            "reported_site", "severity", "status", "rca_required", "created_by", "owner", "modified",
        ],
        limit_page_length=0,
    )
    items_by_name = {item.name: item for item in items}
    ordered = [items_by_name[name] for name in item_names if name in items_by_name]
    _add_assignee_names(ordered)

    content = _build_items_workbook(project, ordered, _latest_comments([item.name for item in ordered]))
    return {
        "filename": f"{project.name}-items-{nowdate()}.xlsx",
        "content": base64.b64encode(content).decode(),
    }


def _latest_comments(item_names: list[str], limit: int = 2) -> dict[str, list]:
    """The newest comments of each Item, newest first."""
    if not item_names:
        return {}
    comments = frappe.get_all(
        "Comment",
        filters={
            "reference_doctype": "JH Project Item",
            "reference_name": ["in", item_names],
            "comment_type": "Comment",
        },
        fields=["reference_name", "owner", "content", "creation"],
        order_by="creation desc",
        limit_page_length=0,
    )
    latest: dict[str, list] = {}
    for comment in comments:
        rows = latest.setdefault(comment.reference_name, [])
        if len(rows) < limit:
            rows.append(comment)
    return latest


def _build_items_workbook(project, items: list, comments: dict[str, list]) -> bytes:
    """Same look as the Time Sheet download: bold white headings on dark blue,
    thin borders, wrapped text."""
    show_priority = project.get("show_status_priority") is None or cint(project.show_status_priority)
    statuses = {
        row.name: row
        for row in frappe.get_all("JH Project Item Status", fields=["name", "status_name", "status_number"], limit_page_length=0)
    }
    users = {item.created_by or item.owner for item in items} | {
        comment.owner for rows in comments.values() for comment in rows
    }
    names = dict(frappe.get_all(
        "JH User Master", filters={"user": ["in", list(users) or [""]]}, fields=["user", "full_name"], as_list=True
    ))

    def person(user):
        return names.get(user) or user or ""

    def numbered(number, label):
        return f"{cint(number):02d} · {label}" if show_priority else label

    def status_label(name):
        status = statuses.get(name)
        return numbered(status.status_number, status.status_name) if status else (name or "")

    def date_time(value):
        return get_datetime(value).strftime("%d-%m-%Y %H:%M") if value else ""

    def comment_text(content):
        return " ".join(html.unescape(strip_html(content or "")).split())

    # Latest comment, a blank line, then the previous one.
    def comments_cell(item):
        return "\n\n".join(
            f"{person(comment.owner)} ({date_time(comment.creation)}): {comment_text(comment.content)}"
            for comment in comments.get(item.name, [])
        )

    columns = [
        ("Item ID", 14, lambda item: item.name),
        ("Item Description", 40, lambda item: item.item_description or ""),
        ("Req/Defect", 11, lambda item: item.requirement_or_defect or ""),
        ("Due Date (Actual)", 13, lambda item: _email_date(item.due_date)),
        ("Task Due Date", 13, lambda item: _email_date(item.revised_due_date)),
        ("Reported Site", 16, lambda item: item.reported_site or ""),
        ("Assigned To", 28, lambda item: item.assignees),
        ("Severity", 13, lambda item: numbered(SEVERITY_PRIORITY.get(item.severity, 99), item.severity) if item.severity else ""),
        ("Status", 16, lambda item: status_label(item.status)),
        ("RCA Required", 10, lambda item: "Yes" if cint(item.rca_required) else "No"),
        ("Comments", 60, comments_cell),
        ("Created By", 18, lambda item: person(item.created_by or item.owner)),
        ("Last Modified", 17, lambda item: date_time(item.modified)),
    ]

    wb = Workbook()
    ws = wb.active
    ws.title = "Project Items"
    thin = Side(style="thin", color="BFBFBF")
    border = Border(left=thin, right=thin, top=thin, bottom=thin)
    header_fill = PatternFill("solid", fgColor="1F4E78")

    for col, (label, width, _value) in enumerate(columns, 1):
        cell = ws.cell(row=1, column=col, value=label)
        cell.font = Font(bold=True, color="FFFFFF")
        cell.fill = header_fill
        cell.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
        cell.border = border
        ws.column_dimensions[get_column_letter(col)].width = width
    ws.freeze_panes = "A2"

    for row, item in enumerate(items, 2):
        for col, (_label, _width, value) in enumerate(columns, 1):
            cell = ws.cell(row=row, column=col, value=value(item))
            cell.alignment = Alignment(vertical="top", wrap_text=True)
            cell.border = border

    output = BytesIO()
    wb.save(output)
    return output.getvalue()


def _version_changes(data: dict, field_labels: dict, employee_names: dict) -> list[dict[str, Any]]:
    """The user-visible changes in one Version. System fields are ignored."""
    changes = [
        {"field": field_labels.get(change[0], change[0]), "from": change[1], "to": change[2]}
        for change in data.get("changed", [])
        if change[0] not in SYSTEM_FIELDS
    ]
    assignment_change = _assignment_change(data, employee_names)
    if assignment_change:
        changes.append(assignment_change)
    return changes


def _has_edits(item_name: str) -> bool:
    """True once the Item has a saved edit. The Item list uses the same rule
    (an "Item edited" audit entry) to disable its Delete button."""
    field_labels = {field.fieldname: field.label for field in frappe.get_meta("JH Project Item").fields}
    employee_names = {}
    versions = frappe.get_all(
        "Version",
        filters={"ref_doctype": "JH Project Item", "docname": item_name},
        pluck="data",
    )
    for raw in versions:
        try:
            data = json.loads(raw or "{}")
        except (TypeError, ValueError):
            continue
        if _version_changes(data, field_labels, employee_names):
            return True
    return False


def _assignment_change(version_data: dict, employee_names: dict) -> dict[str, str] | None:
    """Summarize an Assigned Participants change from a Version log entry.

    Frappe logs child table edits as rows added, removed or changed, not as
    field changes. The Item form re-sends every row on save, so an
    unchanged list also appears as rows removed and added; only the net
    difference is a real change.
    """
    added, removed = set(), set()
    for key, target in (("added", added), ("removed", removed)):
        for row in version_data.get(key, []):
            if row and row[0] == "assigned_participants" and isinstance(row[1], dict):
                target.add(row[1].get("employee"))
    for row in version_data.get("row_changed", []):
        if row and row[0] == "assigned_participants":
            for fieldname, old, new in row[3]:
                if fieldname == "employee":
                    removed.add(old)
                    added.add(new)
    added, removed = added - removed - {None}, removed - added - {None}
    if not added and not removed:
        return None

    def names(employees: set) -> str:
        for employee in employees - employee_names.keys():
            employee_names[employee] = frappe.db.get_value("JH User Master", employee, "full_name") or employee
        return ", ".join(sorted(employee_names[employee] for employee in employees)) or "—"

    return {"field": "Assigned Participants (removed → added)", "from": names(removed), "to": names(added)}


@frappe.whitelist(methods=["POST"])
def send_project_item_email(
    item_name: str,
    recipients: list[str],
    message: str = "",
    cc: list[str] | None = None,
) -> dict[str, str]:
    """Email an Item message only to selected participants of its Project.
    CC is optional and, like To, limited to the Project's participants. The
    sender may also copy themselves, even when they are not a participant."""
    if not item_name or not isinstance(recipients, list) or not recipients:
        frappe.throw("Select at least one To participant")
    if any(not isinstance(value, str) or not value for value in recipients):
        frappe.throw("Recipients must be selected from the Project Participant List")
    cc = cc or []
    if not isinstance(cc, list) or any(not isinstance(value, str) or not value for value in cc):
        frappe.throw("CC must be selected from the Project Participant List")
    if not message or not message.strip():
        frappe.throw("Message is required")

    recipients = list(dict.fromkeys(recipients))
    # Someone in To is not copied again in CC.
    cc = [name for name in dict.fromkeys(cc) if name not in recipients]

    item = frappe.get_doc("JH Project Item", item_name)
    # Sending is an action, so a manager who only views a team Project cannot.
    item.check_permission("write")
    project = frappe.get_doc("JH Project", item.project)
    project.check_permission("read")
    participant_ids = {row.employee for row in project.participants}
    sender_id = frappe.db.get_value("JH User Master", {"user": frappe.session.user}, "name")
    selected = recipients + cc
    if not set(recipients).issubset(participant_ids) or not set(cc).issubset(participant_ids | {sender_id} - {None}):
        frappe.throw("Email recipients must be Project participants")

    users = frappe.get_list(
        "JH User Master",
        filters={"name": ["in", selected]},
        fields=["name", "email", "full_name"],
        limit_page_length=len(selected),
    )
    users_by_name = {user.name: user for user in users}
    if len(users_by_name) != len(selected):
        frappe.throw("One or more selected participants are unavailable")
    for user in users:
        if not user.email or not validate_email_address(user.email, throw=False):
            frappe.throw(f"Participant {user.full_name or user.name} needs a valid email address")

    # Subject and body come from the JH Email Template ITEM_EMAIL_TEMPLATE.
    # The template does not autoescape, so user text is escaped here.
    sender_name = frappe.db.get_value("JH User Master", {"user": frappe.session.user}, "full_name") or frappe.session.user
    table_item = frappe._dict(item.as_dict())
    _add_assignee_names([table_item])
    sent = send_template_email(
        ITEM_EMAIL_TEMPLATE,
        {
            "sender_name": escape_html(sender_name),
            "message": escape_html(message.strip()).replace(chr(10), "<br>"),
            "project_id": escape_html(project.name),
            "project_name": escape_html(project.project_name or ""),
            "item_id": escape_html(item.name),
            "item_description": escape_html(item.item_description or ""),
            "item_title": item.item_description or "",
            # Built from escaped values, so the template can output it as is.
            "item_table": _items_table_html(project, [table_item]),
            "digitrack_url": frappe.utils.get_url("/jh-digitrack/"),
        },
        source_document="JH Project Item",
        recipients=[users_by_name[name].email for name in recipients],
        cc=[users_by_name[name].email for name in cc],
    )
    if not sent:
        frappe.throw("The email could not be sent. Please try again or contact the administrator.")
    return {"status": "sent"}


@frappe.whitelist(methods=["POST"])
def approve_rca_and_close(item_name: str, status: str, approval_comments: str) -> dict[str, str]:
    if not item_name or not status or not approval_comments or not approval_comments.strip():
        frappe.throw("Item, a Closed workflow status, and RCA approval comments are required")
    item = frappe.get_doc("JH Project Item", item_name)
    item.check_permission("write")
    if not item.rca_required:
        frappe.throw("This Item does not require RCA approval")
    if get_workflow_state(item.status) == "Closed":
        frappe.throw("This Item is already in a Closed workflow status")
    if get_workflow_state(status) != "Closed":
        frappe.throw("Select a status with the Closed workflow")

    item.status = status
    item.rca_approved = 1
    item.rca_approved_by = frappe.session.user
    item.rca_approved_at = now_datetime()
    item.rca_approval_comments = approval_comments.strip()
    item.flags.rca_approval = True
    item.save()
    # The approval comments also go on the Item timeline as a comment.
    comments = escape_html(item.rca_approval_comments).replace(chr(10), "<br>")
    item.add_comment("Comment", f"<b>RCA approved and closed:</b> {comments}")
    return {"name": item.name, "status": item.status, "rca_approved_by": item.rca_approved_by}


def send_scheduled_update_emails():
    """Daily job: email the update digest of each Project whose interval is due.

    A Project qualifies when it is not Closed or Cancelled, its Update Email
    Interval (Days) is more than 0, and it has Items whose status has the Open
    workflow. The Due Date is not checked. The first digest goes out on the
    first run after the interval is set, then again every N days. The digest
    goes to every participant with a valid email, with the Project creator in CC.
    """
    today = getdate(nowdate())
    projects = frappe.get_all(
        "JH Project",
        filters={
            "status": ["not in", ["Closed", "Cancelled"]],
            "update_email_interval_days": [">", 0],
        },
        pluck="name",
    )
    for project_id in projects:
        try:
            _send_scheduled_update_email(frappe.get_doc("JH Project", project_id), today)
            frappe.db.commit()
        except Exception:
            frappe.db.rollback()
            frappe.log_error(title=f"Project update email failed for {project_id}")


def _send_scheduled_update_email(project, today) -> None:
    if not _is_update_email_due(project, today):
        return
    open_items = _get_open_workflow_items(project.name)
    if not open_items:
        return
    recipients = _get_participant_emails(project)
    if not recipients:
        return

    creator_email = frappe.db.get_value("User", project.created_by or project.owner, "email")
    cc = [creator_email] if creator_email and creator_email not in recipients else []
    # Sent through send_notification_email so the digest is logged to JH Emails
    # like the other Project emails. It also lists every participant in the To
    # header, so it goes out as one shared email they can Reply All to.
    sent = send_notification_email(
        "JH Project",
        recipients,
        f"Project Update: {project.name} — {project.project_name}",
        _update_email_message(project, open_items),
        cc=cc,
        sender=project.created_by or project.owner,
    )
    if not sent:
        # Not marked as sent, so the next daily run tries again.
        return
    # set_value skips validate and keeps "modified", so open editors are not
    # told the Project changed under them.
    frappe.db.set_value("JH Project", project.name, "last_update_email_sent_on", today, update_modified=False)


def _is_update_email_due(project, today) -> bool:
    interval = cint(project.update_email_interval_days)
    if interval <= 0 or project.status in {"Closed", "Cancelled"}:
        return False
    if not project.last_update_email_sent_on:
        return True
    return (today - getdate(project.last_update_email_sent_on)).days >= interval


def _get_participant_emails(project) -> list[str]:
    employee_ids = list({row.employee for row in project.participants})
    if not employee_ids:
        return []
    emails = frappe.get_all("JH User Master", filters={"name": ["in", employee_ids]}, pluck="email")
    valid = [email for email in emails if email and validate_email_address(email)]
    return list(dict.fromkeys(valid))


def _get_status_numbers() -> dict[str, int]:
    rows = frappe.get_all("JH Project Item Status", fields=["name", "status_number"], limit_page_length=1000)
    return {row.name: row.status_number or 999 for row in rows}


def _get_open_workflow_items(project_id: str) -> list:
    """Return the Project's Items that are not deleted and whose status has the
    Open workflow, sorted by severity, then status number."""
    open_statuses = frappe.get_all("JH Project Item Status", filters={"workflow_state": "Open"}, pluck="name")
    if not open_statuses:
        return []
    status_numbers = _get_status_numbers()
    items = frappe.get_all(
        "JH Project Item",
        filters={"project": project_id, "deleted_at": ["is", "not set"], "status": ["in", open_statuses]},
        fields=["name", "item_description", "requirement_or_defect", "severity", "status", "due_date", "revised_due_date", "reported_site", "rca_required"],
        limit_page_length=5000,
    )
    items.sort(key=lambda item: (SEVERITY_PRIORITY.get(item.severity, 999), status_numbers.get(item.status, 999), item.name))
    _add_assignee_names(items)
    return items


def _add_assignee_names(items: list) -> None:
    """Set item.assignees to the comma-separated names of each Item's Assigned Participants."""
    if not items:
        return
    rows = frappe.get_all(
        "JH Project Participant",
        filters={"parenttype": "JH Project Item", "parentfield": "assigned_participants", "parent": ["in", [item.name for item in items]]},
        fields=["parent", "employee"],
        order_by="idx asc",
        limit_page_length=0,
    )
    names = dict(frappe.get_all(
        "JH User Master",
        filters={"name": ["in", list({row.employee for row in rows})]},
        fields=["name", "full_name"],
        as_list=True,
    )) if rows else {}
    by_item: dict[str, list[str]] = {}
    for row in rows:
        name = names.get(row.employee) or row.employee
        if name not in by_item.setdefault(row.parent, []):
            by_item[row.parent].append(name)
    for item in items:
        item.assignees = ", ".join(by_item.get(item.name, []))


def _email_date(value) -> str:
    """Dates in Project emails use the module's dd-mm-yyyy format."""
    return getdate(value).strftime("%d-%m-%Y") if value else ""


def _update_email_message(project, open_items: list) -> str:
    return (
        f"<p>{escape_html(project.name)} — {escape_html(project.project_name)} has "
        f"{len(open_items)} Item(s) in an Open workflow status, listed by severity.</p>"
        + _items_table_html(project, open_items)
    )


# How many of an Item's latest comments the Project emails show, in full.
EMAIL_COMMENTS_PER_ITEM = 2


def _latest_comments(item_names: list[str]) -> dict[str, list]:
    """The newest EMAIL_COMMENTS_PER_ITEM comments of each Item, newest first."""
    if not item_names:
        return {}
    rows = frappe.get_all(
        "Comment",
        filters={"reference_doctype": "JH Project Item", "reference_name": ["in", item_names], "comment_type": "Comment"},
        fields=["reference_name", "comment_by", "owner", "content", "creation"],
        order_by="creation desc",
        limit_page_length=0,
    )
    by_item: dict[str, list] = {}
    for row in rows:
        latest = by_item.setdefault(row.reference_name, [])
        if len(latest) < EMAIL_COMMENTS_PER_ITEM:
            latest.append(row)
    return by_item


def _comments_html(comments: list) -> str:
    """The "Last 2 Comments" cell: each comment in full as "Name (date): text",
    newest first, keeping the comment's own line breaks."""
    if not comments:
        return ""
    blocks = []
    for comment in comments:
        # Comments are saved as HTML; the email shows them as plain text, so
        # turn line and paragraph breaks into new lines before stripping tags.
        content = re.sub(r"(?i)<br\s*/?>|</p>|</div>|</li>", "\n", comment.content or "")
        lines = [" ".join(line.split()) for line in html.unescape(strip_html(content)).split("\n")]
        text = "<br>".join(escape_html(line) for line in lines if line)
        blocks.append(f"<b>{escape_html(comment.comment_by or comment.owner or '')}</b> ({_email_date(comment.creation)}): {text}")
    return "<hr style='border:0;border-top:1px solid #ddd;margin:6px 0'>".join(blocks)


def _items_table_html(project, items: list) -> str:
    """The Item details table shared by the Project emails (the update digest
    and the Item message), with each Item's latest comments as the last column.
    Each item needs .assignees set (_add_assignee_names)."""
    status_numbers = _get_status_numbers()
    comments = _latest_comments([item.name for item in items])
    show_priority = project.get("show_status_priority") is None or cint(project.show_status_priority)

    def numbered_cell(number, label):
        label = escape_html(label or "")
        return f"{number:02d} · {label}" if show_priority else label

    rows = "".join(
        "<tr>"
        f"<td>{escape_html(item.name)}</td>"
        f"<td style='min-width:180px'>{escape_html(item.item_description or '')}</td>"
        f"<td>{numbered_cell(status_numbers.get(item.status, 999), item.status)}</td>"
        f"<td>{escape_html(item.requirement_or_defect or '')}</td>"
        f"<td>{numbered_cell(SEVERITY_PRIORITY.get(item.severity, 999), item.severity)}</td>"
        f"<td>{_email_date(item.due_date)}</td>"
        f"<td>{_email_date(item.revised_due_date)}</td>"
        f"<td>{escape_html(item.reported_site or '')}</td>"
        f"<td>{escape_html(item.get('assignees') or '')}</td>"
        f"<td>{'Yes' if item.rca_required else 'No'}</td>"
        f"<td style='min-width:220px'>{_comments_html(comments.get(item.name))}</td></tr>"
        for item in items
    )
    return (
        "<table border='1' cellpadding='6' cellspacing='0'><thead><tr>"
        "<th>Item ID</th><th>Description</th><th>Status</th><th>Req/Defect</th><th>Severity</th>"
        "<th>Item Due Date</th><th>Task Due Date</th><th>Reported Site</th><th>Assigned To</th><th>RCA Required</th><th>Last 2 Comments</th>"
        f"</tr></thead><tbody>{rows}</tbody></table>"
    )


def notify_item_assignees(doc, method=None):
    """after_insert of JH Project Item: email the new Item's assignees.

    Queued to run after the save commits, so the Item is saved even if the
    mail server is down, and the email shows the saved values.
    """
    frappe.enqueue(
        "jh_digitrack.api.project_items.send_item_assigned_email",
        item_name=doc.name,
        enqueue_after_commit=True,
    )


def notify_added_item_assignees(doc, method=None):
    """on_update of JH Project Item: email the participants just added to an
    existing Item's assignees. The Item's creation is covered by
    notify_item_assignees, and assignees who were already there get nothing."""
    previous = doc.get_doc_before_save()
    if previous is None or doc.deleted_at:
        return
    already_assigned = {row.employee for row in previous.assigned_participants}
    added = list(dict.fromkeys(row.employee for row in doc.assigned_participants if row.employee not in already_assigned))
    if not added:
        return
    frappe.enqueue(
        "jh_digitrack.api.project_items.send_item_assignee_added_email",
        item_name=doc.name,
        employee_ids=added,
        added_by=frappe.session.user,
        enqueue_after_commit=True,
    )


def send_item_assigned_email(item_name: str) -> None:
    """Send the Project Item Assigned template to the Item's assignees.

    One email goes to every assignee with a valid email address, except the
    creator when they assigned the Item to themselves.
    """
    item = frappe.get_doc("JH Project Item", item_name)
    if item.deleted_at:
        return
    creator = item.created_by or item.owner
    employee_ids = [row.employee for row in item.assigned_participants]
    _email_item_assignees(item, ITEM_ASSIGNED_TEMPLATE, employee_ids, sender=creator)


def send_item_assignee_added_email(item_name: str, employee_ids: list[str], added_by: str) -> None:
    """Send the Project Item Assigned template, worded for an existing Item,
    to the participants just added to the Item, except the user who added them when they added
    themselves. Anyone removed again before this runs is skipped."""
    item = frappe.get_doc("JH Project Item", item_name)
    if item.deleted_at:
        return
    added_by_name = frappe.db.get_value("JH User Master", {"user": added_by}, "full_name") or added_by
    _email_item_assignees(
        item, ITEM_ASSIGNED_TEMPLATE, employee_ids, sender=added_by,
        extra_context={"added_by_name": escape_html(added_by_name)},
    )


def _email_item_assignees(item, template: str, notify_ids: list[str], sender: str, extra_context: dict | None = None) -> None:
    """Email an Item template to the given assignees (those still assigned,
    with a valid email address, other than the sender). The email lists all
    of the Item's assignees and the Item's latest comments."""
    employee_ids = list(dict.fromkeys(row.employee for row in item.assigned_participants))
    notify_ids = set(notify_ids) & set(employee_ids)
    if not notify_ids:
        return
    users = frappe.get_all(
        "JH User Master",
        filters={"name": ["in", employee_ids]},
        fields=["name", "full_name", "user", "email"],
        limit_page_length=len(employee_ids),
    )
    names = {user.name: user.full_name or user.name for user in users}
    recipients = list(dict.fromkeys(
        user.email
        for user in users
        if user.name in notify_ids and user.user != sender and user.email and validate_email_address(user.email)
    ))
    if not recipients:
        return

    project = frappe.get_doc("JH Project", item.project)
    context = _item_email_context(item, project, [names.get(employee, employee) for employee in employee_ids])
    context["last_comments"] = _comments_html(_latest_comments([item.name]).get(item.name))
    context.update(extra_context or {})
    send_template_email(
        template,
        context,
        source_document="JH Project Item",
        recipients=recipients,
        sender=sender,
    )


def _item_email_context(item, project, assignee_names: list[str]) -> dict[str, str]:
    """Template variables shared by the Project Item emails. Values from user
    input are escaped, because JH Email Templates render without autoescape."""
    creator = item.created_by or item.owner
    creator_name = frappe.db.get_value("JH User Master", {"user": creator}, "full_name") or creator
    return {
        "creator_name": escape_html(creator_name),
        "project_id": escape_html(project.name),
        "project_name": escape_html(project.project_name or ""),
        "item_id": escape_html(item.name),
        "item_description": escape_html(item.item_description or "").replace(chr(10), "<br>"),
        "item_title": item.item_description or "",
        "requirement_or_defect": escape_html(item.requirement_or_defect or ""),
        "severity": escape_html(item.severity or ""),
        "status": escape_html(item.status or ""),
        "due_date": _email_date(item.due_date),
        "revised_due_date": _email_date(item.revised_due_date),
        "reported_site": escape_html(item.reported_site or ""),
        "rca_required": "Yes" if cint(item.rca_required) else "No",
        "assignees": escape_html(", ".join(assignee_names)),
        "created_on": getdate(item.created_at or item.creation).strftime("%d-%m-%Y"),
        "digitrack_url": frappe.utils.get_url("/jh-digitrack/"),
    }


def send_item_due_today_emails():
    """Daily job: alert the assignees of every Item that is due today.

    The date in force is the Task Due Date when set, else the Due Date
    (Actual). Only Items that are not deleted, whose status has the Open
    workflow, and whose Project is not Closed or Cancelled are included. Each
    Item gets one email, to all its assignees with a valid email address.
    """
    today = getdate(nowdate())
    open_statuses = frappe.get_all("JH Project Item Status", filters={"workflow_state": "Open"}, pluck="name")
    if not open_statuses:
        return
    item_names = frappe.get_all(
        "JH Project Item",
        filters={"deleted_at": ["is", "not set"], "status": ["in", open_statuses]},
        or_filters=[
            ["revised_due_date", "=", today],
            ["due_date", "=", today],
        ],
        pluck="name",
        limit_page_length=0,
    )
    for item_name in item_names:
        try:
            _send_item_due_today_email(item_name, today)
            frappe.db.commit()
        except Exception:
            frappe.db.rollback()
            frappe.log_error(title=f"Project Item due date alert failed for {item_name}")


def _send_item_due_today_email(item_name: str, today) -> bool:
    item = frappe.get_doc("JH Project Item", item_name)
    # The or_filters above also match an Item whose Due Date (Actual) is today
    # but that has since been revised to another day: skip it.
    if getdate(item.revised_due_date or item.due_date) != today:
        return False
    # A re-run of the job on the same day must not email the assignees twice.
    sent_key = f"jh_project_item_due_alert:{item.name}:{today}"
    if frappe.cache.get_value(sent_key, expires=True):
        return False
    project = frappe.get_doc("JH Project", item.project)
    if project.status in {"Closed", "Cancelled"}:
        return False

    employee_ids = list(dict.fromkeys(row.employee for row in item.assigned_participants))
    if not employee_ids:
        return False
    users = frappe.get_all(
        "JH User Master",
        filters={"name": ["in", employee_ids]},
        fields=["name", "full_name", "email"],
        limit_page_length=len(employee_ids),
    )
    names = {user.name: user.full_name or user.name for user in users}
    recipients = list(dict.fromkeys(
        user.email for user in users if user.email and validate_email_address(user.email)
    ))
    if not recipients:
        return False

    context = _item_email_context(item, project, [names.get(employee, employee) for employee in employee_ids])
    context["due_on"] = _email_date(today)
    context["is_revised"] = bool(item.revised_due_date)
    sent = send_template_email(
        ITEM_DUE_TODAY_TEMPLATE,
        context,
        source_document="JH Project Item",
        recipients=recipients,
        sender=item.created_by or item.owner,
    )
    if sent:
        frappe.cache.set_value(sent_key, 1, expires_in_sec=2 * 24 * 60 * 60)
    return sent
