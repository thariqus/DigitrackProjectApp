"""Ad-hoc approvals: an employee raises a request and picks who approves it, level by level.

Screens (DigiTrack > Approvals)
- My Requests: requests I raised; create, resubmit after rejection, cancel, add approvers.
- Participation: requests where I am an approver (or act for one through JH Delegation).
Rules live in helpers/adhoc_flow.py; the Excel export in adhoc_approval_export.py.
"""

import json
from collections import defaultdict

import frappe
from frappe import _
from frappe.utils import cint, flt

from jh_digitrack.api.adhoc_approval_export import build_workbook
from jh_digitrack.api.adhoc_approval_pdf import build_pdf
from jh_digitrack.api.adhoc_attachment import attach_drafts, drop_attachments, list_attachments
from jh_digitrack.api.helpers.adhoc_access import require_digisign_access, users_with_access
from jh_digitrack.api.helpers.adhoc_flow import OPEN_ROW, REQUEST, USER_MASTER, AdhocFlow, approver_problem, employee_of
from jh_digitrack.api.helpers.adhoc_levels import clean_level_name, in_order, parse_levels
from jh_digitrack.api.helpers.adhoc_notify import notify_after_change, snapshot
from jh_digitrack.api.helpers.adhoc_text import to_plain, to_stored
from jh_digitrack.api.helpers.org_hierarchy import OrgHierarchy

LIST_FIELDS = [
	"name", "subject", "status", "requester", "requester_name", "requested_on",
	"has_amount", "amount", "currency", "current_level", "round", "modified",
]
PARTICIPATION_SCOPES = ("pending", "all")


# ---------------------------------------------------------------------------
# Lists
# ---------------------------------------------------------------------------


@frappe.whitelist(methods=["GET"])
def get_my_requests(status: str | None = None):
	require_digisign_access()
	filters = {"requester_user": frappe.session.user}
	if status:
		filters["status"] = status
	rows = frappe.get_all(REQUEST, filters=filters, fields=LIST_FIELDS, order_by="creation desc", limit=500)
	return _with_level_counts(rows)


@frappe.whitelist(methods=["GET"])
def get_participation(scope: str = "pending"):
	require_digisign_access()
	if scope not in PARTICIPATION_SCOPES:
		frappe.throw(_("Scope must be one of {0}.").format(", ".join(PARTICIPATION_SCOPES)))
	rows = _participation_rows(scope)
	names = list({r.parent for r in rows})
	if not names:
		return []
	requests = frappe.get_all(REQUEST, filters={"name": ["in", names]}, fields=LIST_FIELDS, order_by="creation desc")
	my_rows = {}
	for r in rows:
		# One person may appear on a request twice (self + delegated); keep the row that needs action.
		if r.parent not in my_rows or r.status == "Pending":
			my_rows[r.parent] = r
	for req in requests:
		mine = my_rows[req.name]
		req.update({"my_level": mine.level, "my_status": mine.status, "on_behalf_of": mine.on_behalf_of})
	return _with_level_counts(requests)


@frappe.whitelist(methods=["GET"])
def get_counts():
	"""Badge numbers for the two tabs."""
	require_digisign_access()
	return {
		"awaiting_me": len({r.parent for r in _participation_rows("pending")}),
		"my_open": frappe.db.count(REQUEST, {"requester_user": frappe.session.user, "status": "Pending"}),
	}


# ---------------------------------------------------------------------------
# One request
# ---------------------------------------------------------------------------


@frappe.whitelist(methods=["GET"])
def get_request(name: str):
	flow = _flow_for_view(name)
	return _detail(flow)


@frappe.whitelist(methods=["POST"])
def create_request(subject: str, description: str, levels, has_amount=0, amount=None, currency=None, files=None, notify_approvers=0):
	"""levels: [{name, approvers: [{employee, sign}]}], first level first.
	notify_approvers: email every approver once the whole request is approved.

	Files are uploaded first (upload_draft) and attached here, so a request never goes out without them."""
	require_digisign_access()
	me = employee_of(frappe.session.user)
	if not me:
		frappe.throw(_("Your login is not linked to an employee record."))
	doc = frappe.new_doc(REQUEST)
	doc.update({
		"requester": me.name,
		"requester_name": me.full_name,
		"requester_user": frappe.session.user,
		"notify_approvers": cint(notify_approvers),
		**_content(subject, description, has_amount, amount, currency),
	})
	flow = AdhocFlow(doc)
	flow.start(parse_levels(levels))
	doc.insert(ignore_permissions=True)
	attach_drafts(flow, _parse_list(files) if files else [])
	flow.require_pdf_to_sign()
	notify_after_change(doc, None)
	return _detail(flow)


@frappe.whitelist(methods=["POST"])
def act(name: str, action: str, remarks: str | None = None, signature: str | None = None, placements=None, comments=None, files_seen=None):
	"""Approve or reject at my level. Approving may carry my signature, where it goes on each PDF, and my comments there.

	files_seen: the attachments I had open; approving is refused when they are not the ones on the request now."""
	if action == "approve":
		seen = _parse_list(files_seen) if files_seen is not None else None
		return _change(name, lambda flow: flow.approve(to_stored(remarks), signature, placements, comments, seen))
	if action == "reject":
		return _change(name, lambda flow: flow.reject(to_stored(remarks)))
	frappe.throw(_("Action must be approve or reject."))


@frappe.whitelist(methods=["POST"])
def add_approvers(name: str, approvers, signers=None, level=None, level_name: str = ""):
	"""Add people to an unfinished level, or as a new last level when none is given."""
	return _change(name, lambda flow: flow.add_approvers(
		_parse_list(approvers), _parse_list(signers) if signers else [], cint(level), clean_level_name(level_name)))


@frappe.whitelist(methods=["POST"])
def rename_level(name: str, level, level_name: str = ""):
	return _change(name, lambda flow: flow.rename_level(cint(level), level_name))


@frappe.whitelist(methods=["POST"])
def reassign(name: str, employee: str, remarks: str | None = None):
	"""Hand my turn to another employee who is not on the request yet."""
	return _change(name, lambda flow: flow.reassign(employee, to_stored(remarks)))


@frappe.whitelist(methods=["POST"])
def remove_approver(name: str, row_name: str):
	return _change(name, lambda flow: flow.remove_approvers(row_name=row_name))


@frappe.whitelist(methods=["POST"])
def remove_level(name: str, level):
	"""Remove everyone in a level where nobody has acted yet."""
	return _change(name, lambda flow: flow.remove_approvers(level=_level_number(level)))


@frappe.whitelist(methods=["POST"])
def set_must_sign(name: str, row_name: str | None = None, must_sign=0, level=None):
	"""Requester only: whether one approver, or everyone still to act in a level, must sign to approve."""
	level = _level_number(level) if level else None
	return _change(name, lambda flow: flow.set_must_sign(bool(cint(must_sign)), row_name, level))


@frappe.whitelist(methods=["POST"])
def resubmit(name: str, subject: str, description: str, has_amount=0, amount=None, currency=None, levels=None, files=None,
		removed_files=None, notify_approvers=None):
	"""Without levels, the same approvers are asked again; without notify_approvers, that choice stays. removed_files: attachments to leave out of the new round."""
	dropped = []
	changes = _content(subject, description, has_amount, amount, currency)
	if notify_approvers is not None:
		changes["notify_approvers"] = cint(notify_approvers)

	def run(flow):
		flow.resubmit(changes, parse_levels(levels) if levels else None)
		dropped.extend(drop_attachments(flow, _parse_list(removed_files) if removed_files else []))
		attach_drafts(flow, _parse_list(files) if files else [])
		flow.require_pdf_to_sign()

	detail = _change(name, run)
	for file_doc in dropped:
		file_doc.delete(ignore_permissions=True)
	return detail


@frappe.whitelist(methods=["POST"])
def cancel(name: str, remarks: str | None = None):
	return _change(name, lambda flow: flow.cancel(to_stored(remarks)))


# ---------------------------------------------------------------------------
# Approver picker and hierarchy
# ---------------------------------------------------------------------------


@frappe.whitelist(methods=["GET"])
def search_approvers(search: str = ""):
	"""Active employees who can open DigiSign, me included. Matches name, employee code or email."""
	require_digisign_access()
	like = f"%{(search or '').strip()}%"
	return frappe.get_all(
		USER_MASTER,
		filters=[["active", "=", 1], ["user", "in", users_with_access() or [""]]],
		or_filters={"full_name": ["like", like], "name": ["like", like], "email": ["like", like]},
		fields=["name", "full_name", "designation_name", "department_name", "email"],
		order_by="full_name asc",
		limit=30,
	)


@frappe.whitelist(methods=["GET"])
def preview_order(approvers):
	"""The given approvers in hierarchy order, with each one's rank and managers, for the form."""
	require_digisign_access()
	employees = _parse_list(approvers)
	org = OrgHierarchy()
	names = _names(set(employees) | {m for e in employees for m in org.chain(e)})
	return [
		{
			"employee": e,
			"full_name": names.get(e, e),
			"rank": org.rank(e),
			"reports_to": [names.get(m, m) for m in org.chain(e)[:3]],
		}
		for e in org.sort_junior_first(employees)
	]


@frappe.whitelist(methods=["GET"])
def my_reporting_line():
	"""My managers, nearest first: a one-click starting list of approvers."""
	require_digisign_access()
	me = employee_of(frappe.session.user)
	if not me:
		return []
	chain = OrgHierarchy().chain(me.name)
	names = _names(set(chain))
	# problem: why a manager cannot be an approver; the form leaves them out and says so.
	return [{"employee": e, "full_name": names.get(e, e), "problem": approver_problem(e)} for e in chain]


@frappe.whitelist(methods=["GET"])
def list_currencies():
	"""Every currency code an amount can be in."""
	require_digisign_access()
	return frappe.get_all("Currency", pluck="name", order_by="name asc")


# ---------------------------------------------------------------------------
# Download
# ---------------------------------------------------------------------------


@frappe.whitelist(methods=["GET"])
def download(scope: str = "mine", name: str | None = None, status: str | None = None):
	"""Excel of every approval step: one row per action, with request ID, who, when and remarks."""
	require_digisign_access()
	if name:
		docs = [_flow_for_view(name).doc]
		label = name
	else:
		names = _download_names(scope, status)
		docs = [frappe.get_doc(REQUEST, n) for n in names]
		label = "My_Requests" if scope == "mine" else "Participation"
	frappe.response.filename = f"Approvals_{label}.xlsx"
	frappe.response.filecontent = build_workbook(docs)
	frappe.response.type = "binary"


@frappe.whitelist(methods=["GET"])
def download_pdf(name: str):
	"""One request as a PDF, for the requester, its approvers, their delegates and admins."""
	flow = _flow_for_view(name)
	files = [f.file_name for f in list_attachments(flow)]
	frappe.response.filename = f"{name}.pdf"
	frappe.response.filecontent = build_pdf(flow.doc, files, flow.hidden_signers())
	frappe.response.type = "pdf"


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------


def _change(name: str, run):
	"""Load, check view access, run one flow action, notify, and return the fresh detail."""
	flow = _flow_for_view(name, for_update=True)
	before = snapshot(flow.doc)
	run(flow)
	notify_after_change(flow.doc, before)
	return _detail(flow)


def _flow_for_view(name: str, for_update: bool = False) -> AdhocFlow:
	require_digisign_access()
	if not frappe.db.exists(REQUEST, name):
		frappe.throw(_("Request {0} was not found.").format(name), frappe.DoesNotExistError)
	# Approvers can act at the same moment (parallel); each must see what the other just saved.
	flow = AdhocFlow(frappe.get_doc(REQUEST, name, for_update=for_update))
	if not flow.can_view():
		frappe.throw(_("You are not part of this request."), frappe.PermissionError)
	return flow


def _detail(flow: AdhocFlow) -> dict:
	doc = flow.doc
	# The IP address stays in the record only; everyone on the request sees the rest.
	hidden = flow.hidden_signers()
	warn = flow.is_requester() and doc.status == "Pending"
	approvers = [
		{**r.as_dict(), "remarks": to_plain(r.remarks), "signed_ip": None, "can_remove": flow.can_remove(r),
			# Only the requester: they can remove the person, or ask admin.
			"problem": approver_problem(r.approver, r.approver_user) if warn and r.status in OPEN_ROW else None,
			**(_without_signature(r) if r.name in hidden else {})}
		for r in in_order(doc.approvers)
	]
	is_open = doc.status == "Pending"
	return {
		**{f: doc.get(f) for f in LIST_FIELDS},
		"subject": to_plain(doc.subject),
		"description": to_plain(doc.description),
		"signature_required": doc.signature_required,
		"notify_approvers": doc.notify_approvers,
		"approvers": approvers,
		"logs": [{**r.as_dict(), "remarks": to_plain(r.remarks)} for r in doc.logs],
		"attachments": list_attachments(flow),
		"can_attach": flow.can_attach(),
		"is_requester": flow.is_requester(),
		"can_act": flow.can_act(),
		"my_turn": flow.my_turn(),
		"can_add_approvers": is_open and (flow.is_requester() or flow.can_act()),
		"can_set_must_sign": is_open and flow.is_requester(),
		"can_resubmit": doc.status == "Rejected" and flow.is_requester(),
		"can_cancel": doc.status in ("Pending", "Rejected") and flow.is_requester(),
	}


def _without_signature(row) -> dict:
	"""Leaves only where the signature and comments are, so another signature is not put on top of them."""
	comments = [{**c, "text": ""} for c in json.loads(row.signature_comments or "[]")]
	return {"signature": None, "signature_hash": None, "signature_comments": json.dumps(comments)}


def _participation_rows(scope: str) -> list:
	"""My approver rows, plus rows of people who delegated to me, marked with whom I act for."""
	me = frappe.session.user
	general, per_request = _delegations_to(me)
	rows = _approver_rows({"approver_user": ["in", [me, *general]]}, scope)
	for delegator, request in per_request:
		rows += _approver_rows({"approver_user": delegator, "parent": request}, scope)
	if scope == "all":
		rows = _reached(rows)
		rows += _reassigned_rows(me, {r.parent for r in rows})
	for r in rows:
		r.on_behalf_of = r.approver_name if r.approver_user != me else ""
	# On my own request a delegation gives me no turn: only my own step counts.
	mine = set(frappe.get_all(REQUEST, filters={"requester_user": me, "name": ["in", [r.parent for r in rows] or [""]]}, pluck="name"))
	return [r for r in rows if r.approver_user == me or r.parent not in mine]


def _approver_rows(filters: dict, scope: str) -> list:
	filters = {"parenttype": REQUEST, **filters}
	if scope == "pending":
		filters["status"] = "Pending"
	return frappe.get_all(
		"JH Adhoc Request Approver", filters=filters,
		fields=["parent", "level", "status", "approver_user", "approver_name", "received_on"],
	)


def _reached(rows: list) -> list:
	"""Leave out requests still at an earlier level, unless I acted on them in an earlier round."""
	waiting = [r.parent for r in rows if not r.received_on]
	acted = set(frappe.get_all(
		"JH Adhoc Request Log", filters={"parenttype": REQUEST, "actor": frappe.session.user, "parent": ["in", waiting]}, pluck="parent",
	)) if waiting else set()
	return [r for r in rows if r.received_on or r.parent in acted]


def _reassigned_rows(me: str, known: set) -> list:
	"""Requests where I handed my step to someone else: still listed, so I can follow them."""
	logs = frappe.get_all(
		"JH Adhoc Request Log", filters={"parenttype": REQUEST, "action": "Reassigned", "actor": me}, fields=["parent", "level"],
	)
	return [
		frappe._dict(parent=log.parent, level=log.level, status="Reassigned", approver_user=me, approver_name="")
		for log in logs if log.parent not in known
	]


def _delegations_to(user: str) -> tuple[set, list]:
	"""Active delegations to me: users who handed over all approvals, and single requests handed over."""
	today = frappe.utils.today()
	rows = frappe.get_all(
		"JH Delegation",
		filters={"delegate": user, "status": "Active"},
		fields=["delegator", "delegation_type", "from_date", "to_date", "reference_doctype", "reference_name"],
	)
	general = {
		r.delegator for r in rows
		if r.delegation_type == "Permanent"
		or (r.delegation_type == "Temporary" and str(r.from_date) <= today <= str(r.to_date))
	}
	per_request = [
		(r.delegator, r.reference_name) for r in rows
		if r.delegation_type == "Ad-Hoc" and r.reference_doctype == REQUEST
	]
	return general, per_request


def _download_names(scope: str, status: str | None) -> list[str]:
	if scope == "mine":
		return [r.name for r in get_my_requests(status)]
	if scope in PARTICIPATION_SCOPES:
		return [r.name for r in get_participation(scope)]
	frappe.throw(_("Unknown download scope {0}.").format(scope))


def _with_level_counts(rows: list) -> list:
	"""Add the counts the list needs to show 'Level 1 of 3 (1 of 2 approved)'."""
	if not rows:
		return rows
	approvers = defaultdict(list)
	for a in frappe.get_all(
		"JH Adhoc Request Approver",
		filters={"parenttype": REQUEST, "parent": ["in", [r.name for r in rows]]}, fields=["parent", "level", "status"],
	):
		approvers[a.parent].append(a)
	for r in rows:
		r.subject = to_plain(r.subject)
		current = [a.status for a in approvers[r.name] if a.level == r.current_level]
		r.update({
			"total_levels": len({a.level for a in approvers[r.name]}),
			"level_size": len(current), "level_approved": current.count("Approved"),
		})
	return rows


def _content(subject, description, has_amount, amount, currency) -> dict:
	has_amount = cint(has_amount)
	return {
		"subject": to_stored(subject),
		"description": to_stored(description),
		"has_amount": has_amount,
		"amount": flt(amount) if has_amount else 0,
		"currency": (currency or "AED") if has_amount else None,
	}


def _level_number(level) -> int:
	number = cint(level)
	if number < 1:
		frappe.throw(_("Choose a level."))
	return number


def _names(employees: set[str]) -> dict:
	if not employees:
		return {}
	return dict(frappe.get_all(USER_MASTER, filters={"name": ["in", list(employees)]}, fields=["name", "full_name"], as_list=True))


def _parse_list(value) -> list[str]:
	if isinstance(value, str):
		try:
			value = json.loads(value)
		except ValueError:
			frappe.throw(_("The value must be a list."))
	if not isinstance(value, list) or not all(isinstance(v, str) and v for v in value):
		frappe.throw(_("The value must be a list of names."))
	return value
