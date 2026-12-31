"""Ad-hoc approval flow: the requester picks the approvers; each level approves in turn.

Rules
- Approvers sit in levels. Everyone in the current level is Pending at once and acts in any order.
- The next level opens only when everyone in the current level has approved; until then its
  approvers cannot open the request. The last approval closes it as Approved and submits it.
- One rejection at any level closes the round as Rejected. The requester can then edit and
  resubmit (a new round that starts again at level 1, with any approvers) or cancel.
- While the request is Pending, the requester, or the approver whose turn it is, can add approvers
  to an unfinished level or as a new last level. The requester can also rename a level, remove
  approvers who have not acted yet, and change whether they must sign. An approver can remove
  the people they added themselves, until they submit their own decision.
- The requester can be an approver too, and then acts on their own step like anyone else.
- Someone who holds an active JH Delegation from the approver can act for them, except the
  requester: on their own request they act only on their own step.
- The approver whose turn it is can reassign their step, with a reason, to someone who is not on the
  request yet.
- The requester can leave files out when resubmitting, whoever attached them.
- Files are fixed once someone approves. Only the approver whose turn it is can still add one;
  to change the rest, the request is rejected and resubmitted.
- An approver who must sign places their signature on at least one attached PDF, Word, Excel, PNG or JPEG file.
- People in the same level do not see each other's signatures until the level is finished; nor does
  someone who handed their step in that level to another person.
- An approval counts only for the files the approver had open: if they changed meanwhile, it is refused.
- Someone who is an approver and also a delegate in the same level acts for themselves first.
"""

import frappe
from frappe import _
from frappe.utils import now_datetime

from jh_digitrack.api.helpers.adhoc_access import login_problem
from jh_digitrack.api.helpers.delegation import resolve_effective_user
from jh_digitrack.api.helpers.adhoc_levels import by_level, clean_level_name, in_order
from jh_digitrack.api.helpers.adhoc_signature import RowSigner, attached_names, has_pdf_to_sign

REQUEST = "JH Adhoc Request"
USER_MASTER = "JH User Master"
ADMIN_ROLES = {"System Manager", "JH Digitrack Admin"}
OPEN_ROW = ("Waiting", "Pending")
SIGNATURE_RESET = dict.fromkeys(
	("signature", "signed_on", "signed_ip", "signature_hash", "signed_files", "signature_placements",
	"signature_comments"))


class AdhocFlow:
	def __init__(self, doc, user: str | None = None):
		self.doc = doc
		self.user = user or frappe.session.user

	# ------------------------------------------------------------------
	# Actions
	# ------------------------------------------------------------------

	def start(self, levels: list[dict]):
		"""Fill a new request's approvers and open the first turn. The caller inserts the doc."""
		self.doc.status = "Pending"
		self.doc.round = 1
		self.doc.requested_on = now_datetime()
		self._append_levels(levels)
		self._log("Requested", level=0)
		self._open_turns()

	def approve(self, remarks: str | None, signature: str | None = None, placements=None, comments=None, files_seen: list[str] | None = None):
		row = self._require_turn()
		if files_seen is not None and set(files_seen) != set(attached_names(self.doc.name)):
			frappe.throw(_("The files on this request changed while you were reviewing it. Check them again, then approve."))
		if row.sign_required and not signature:
			frappe.throw(_("You must sign this request to approve it."))
		if row.sign_required and not has_pdf_to_sign(self.doc.name):
			frappe.throw(_("There is no PDF, Word, Excel, PNG or JPEG file to sign. Ask the requester to attach one, or reject the request so they can add it."))
		self._close_row(row, "Approved", remarks)
		if signature:
			placed = RowSigner(self.doc, row, self.user).sign(signature, placements, comments)
			if row.sign_required and not placed:
				frappe.throw(_("Place your signature on at least one attached document to approve."))
		self._log("Approved", row.level, remarks, on_behalf_of=row)
		self._open_turns()
		if not self.doc.current_level:
			self.doc.status = "Approved"
		self._save()
		if self.doc.status == "Approved":
			self.doc.submit()

	def reject(self, remarks: str | None):
		if not (remarks or "").strip():
			frappe.throw(_("Give a reason for the rejection."))
		row = self._require_turn()
		self._close_row(row, "Rejected", remarks)
		self._log("Rejected", row.level, remarks, on_behalf_of=row)
		self._close_turns()
		self.doc.status = "Rejected"
		self._save()

	def add_approvers(self, approvers: list[str], signers: list[str] | None = None, level: int | None = None, level_name: str = ""):
		"""Add people to an unfinished level, or as a new last level when none is given."""
		if self.doc.status != "Pending":
			frappe.throw(_("Approvers can be added only while the request is pending."))
		if not (self.is_requester() or self._my_turn_row()):
			frappe.throw(_("Only the requester or the approver whose turn it is can add approvers."), frappe.PermissionError)
		if level:
			level_name = self._unfinished_level(level)[0].level_name
		else:
			level = max(r.level for r in self.doc.approvers) + 1
		added = [self._append_approver(emp, level, level_name, emp in (signers or [])) for emp in approvers]
		if signers:
			self.require_pdf_to_sign()
		for row in added:
			self._log("Approver Added", row.level, row.approver_name)
		self._sort_rows()
		self._open_turns()
		self._save()

	def rename_level(self, level: int, name: str):
		self._require_requester()
		if self.doc.status != "Pending":
			frappe.throw(_("Levels can be renamed only while the request is pending."))
		rows = [r for r in self.doc.approvers if r.level == level]
		if not rows:
			frappe.throw(_("Level {0} is not on the request.").format(level))
		name = clean_level_name(name)
		if name == (rows[0].level_name or ""):
			return
		for row in rows:
			row.level_name = name
		self._log("Level Renamed", level, name or _("(no name)"))
		self._save()

	def reassign(self, employee: str, remarks: str | None):
		"""Hand my turn to another employee, who then approves in my place."""
		if not (remarks or "").strip():
			frappe.throw(_("Give a reason for reassigning."))
		row = self._require_turn()
		info = approver_info(employee)
		self._require_new_approver(info)
		self._log("Reassigned", row.level, " | ".join(filter(None, [f"{row.approver_name} to {info.full_name}", remarks])), on_behalf_of=row)
		row.update({
			"reassigned_from": row.approver_name, "approver": info.name, "approver_name": info.full_name,
			"approver_user": info.user, "added_by": self.user, "received_on": now_datetime(),
		})
		self._save()

	def set_must_sign(self, must_sign: bool, row_name: str | None = None, level: int | None = None):
		"""Ask one approver, or everyone still to act in a level, to sign, or stop asking. Requester only."""
		self._require_requester()
		if self.doc.status != "Pending":
			frappe.throw(_("Signing can be changed only while the request is pending."))
		rows = self._unfinished_level(level) if level else [self._open_row(row_name, _("signing cannot be changed"))]
		changed = [r for r in rows if r.status in OPEN_ROW and bool(r.sign_required) != must_sign]
		if not changed:
			return
		for row in changed:
			row.sign_required = int(must_sign)
		if must_sign:
			self.require_pdf_to_sign()
		for row in changed:
			self._log("Signature Requested" if must_sign else "Signature Waived", row.level, row.approver_name)
		self._save()

	def _require_new_approver(self, info):
		"""Nobody may hold two steps, so a reassigned step cannot go to someone already on the request."""
		listed = next((r for r in self.doc.approvers if info.name == r.approver or info.user == r.approver_user), None)
		if not listed:
			return
		if listed.status in OPEN_ROW:
			frappe.throw(_("{0} is already an approver on this request. Choose someone else.").format(info.full_name))
		frappe.throw(_("{0} has already {1} this request. Choose someone else.").format(info.full_name, listed.status.lower()))

	def remove_approvers(self, row_name: str | None = None, level: int | None = None):
		"""Remove one approver who has not acted yet, or a whole level nobody has acted in.

		Someone who approved or rejected stays: their decision is part of the record.
		At least one approver must be left to act, so removing people can never
		approve a request on its own.
		"""
		if self.doc.status != "Pending":
			frappe.throw(_("Approvers can be removed only while the request is pending."))
		rows = self._unfinished_level(level) if level else [self._open_row(row_name, _("they cannot be removed"))]
		acted = [r.approver_name for r in rows if r.status not in OPEN_ROW]
		if acted:
			frappe.throw(_("{0} already acted in this level. Remove the others one by one.").format(", ".join(acted)))
		if sum(r.status in OPEN_ROW for r in self.doc.approvers) == len(rows):
			frappe.throw(_("{0} is the last approver still to act. Add another approver before removing them.").format(
				", ".join(r.approver_name for r in rows)))
		if not all(self.can_remove(r) for r in rows):
			frappe.throw(_("Only the requester, or the approver who added them and has not decided yet, can remove an approver."), frappe.PermissionError)
		for row in rows:
			self.doc.remove(row)
			self._log("Approver Removed", row.level, row.approver_name)
		self._sort_rows()
		self._open_turns()
		self._save()

	def resubmit(self, changes: dict, levels: list[dict] | None):
		self._require_requester()
		if self.doc.status != "Rejected":
			frappe.throw(_("Only a rejected request can be resubmitted."))
		self.doc.update(changes)
		self.doc.round = (self.doc.round or 1) + 1
		self.doc.status = "Pending"
		if levels is not None:
			self._log_left_out({m["employee"] for level in levels for m in level["approvers"]})
			self.doc.set("approvers", [])
			self._append_levels(levels)
		else:
			self._reset_rows()
		self._log("Resubmitted", 0)
		self._open_turns()
		self._save()

	def require_pdf_to_sign(self):
		if self.has_signers_left() and not has_pdf_to_sign(self.doc.name):
			frappe.throw(_("Approvers sign on a PDF, Word, Excel, PNG or JPEG file, and this request has none that opens. Attach one, or do not ask anyone to sign."))

	def record_attachment(self, action: str, file_name: str):
		"""Log an attachment change in the history; the File itself is saved by the caller."""
		self._log(action, self.doc.current_level or 0, file_name)
		self._save()

	def cancel(self, remarks: str | None):
		self._require_requester()
		if self.doc.status not in ("Pending", "Rejected"):
			frappe.throw(_("This request can no longer be cancelled."))
		self._close_turns()
		self.doc.status = "Cancelled"
		self._log("Cancelled", 0, remarks)
		self._save()

	# ------------------------------------------------------------------
	# Access
	# ------------------------------------------------------------------

	def is_requester(self) -> bool:
		return self.doc.requester_user == self.user

	def is_admin(self) -> bool:
		return self.user == "Administrator" or bool(ADMIN_ROLES & set(frappe.get_roles(self.user)))

	def can_view(self) -> bool:
		if self.is_requester() or self.is_admin():
			return True
		return self._has_acted() or any(r.received_on and self._acts_for(r) for r in self.doc.approvers)

	def _has_acted(self) -> bool:
		"""I approved, rejected or reassigned a step before, maybe in an earlier round."""
		return any(log.actor == self.user for log in self.doc.logs)

	def my_turn(self) -> str | None:
		"""The approver row I would act on now."""
		row = self._my_turn_row() if self.doc.status == "Pending" else None
		return row.name if row else None

	def can_act(self) -> bool:
		return self.doc.status == "Pending" and bool(self._my_turn_row())

	def can_attach(self) -> bool:
		"""The requester until someone approves, or after a rejection; the approver whose turn it is."""
		if self.doc.status == "Rejected":
			return self.is_requester()
		if self.doc.status != "Pending":
			return False
		if self.is_requester() and not any(r.status == "Approved" for r in self.doc.approvers):
			return True
		return bool(self._my_turn_row())

	def can_remove(self, row) -> bool:
		"""The requester, or the approver who added this person, until that approver decides."""
		if self.doc.status != "Pending" or row.status not in OPEN_ROW:
			return False
		if self.is_requester():
			return True
		# A reassigned step also carries added_by, but it was handed over, not added.
		return row.added_by == self.user and not row.reassigned_from and bool(self._my_turn_row())

	def hidden_signers(self) -> set[str]:
		"""Approver rows whose signature I may not see yet: others in my level, until it is finished."""
		if self.doc.status != "Pending":
			return set()
		level = [r for r in self.doc.approvers if r.level == self.doc.current_level]
		mine = {r.name for r in level if self._acts_for(r)}
		if not mine and not self._handed_over_in(self.doc.current_level):
			return set()
		return {r.name for r in level if r.name not in mine}

	def _handed_over_in(self, level: int) -> bool:
		"""I reassigned my step in this level, in this round."""
		return any(log.actor == self.user and log.action == "Reassigned" and log.level == level and log.round == self.doc.round
			for log in self.doc.logs)

	def has_signers_left(self) -> bool:
		return any(r.sign_required and r.status in OPEN_ROW for r in self.doc.approvers)

	def _my_turn_row(self):
		"""My own step first, then one I hold for someone else."""
		mine = [r for r in self.doc.approvers if r.status == "Pending" and self._acts_for(r)]
		return next((r for r in mine if r.approver_user == self.user), mine[0] if mine else None)

	def _acts_for(self, row) -> bool:
		if row.approver_user == self.user:
			return True
		if self.is_requester():
			return False  # on my own request, a delegation must not let me take someone else's step
		return resolve_effective_user(self.user, row.approver_user, self.doc)

	def _require_turn(self):
		if self.doc.status != "Pending":
			frappe.throw(_("This request is {0}; it can no longer be actioned.").format(self.doc.status))
		row = self._my_turn_row()
		if not row:
			frappe.throw(_("It is not your turn to act on this request."), frappe.PermissionError)
		return row

	def _require_requester(self):
		if not self.is_requester():
			frappe.throw(_("Only the requester can do this."), frappe.PermissionError)

	# ------------------------------------------------------------------
	# Rows
	# ------------------------------------------------------------------

	def _append_levels(self, levels: list[dict]):
		for number, level in enumerate(levels, start=1):
			for member in level["approvers"]:
				self._append_approver(member["employee"], number, level["name"], member["sign"])

	def _append_approver(self, employee: str, level: int, level_name: str, sign):
		info = approver_info(employee)
		# By login too: one person may have two employee codes.
		if any(info.name == r.approver or info.user == r.approver_user for r in self.doc.approvers):
			frappe.throw(_("{0} is already an approver on this request.").format(info.full_name or employee))
		return self.doc.append("approvers", {
			"level": level,
			"level_name": level_name,
			"approver": info.name,
			"approver_name": info.full_name,
			"approver_user": info.user,
			"status": "Waiting",
			"sign_required": int(bool(sign)),
			"added_by": self.user,
		})

	def _open_row(self, row_name: str | None, refusal: str):
		"""An approver who has not acted yet; else say why the change is refused."""
		row = next((r for r in self.doc.approvers if r.name == row_name), None)
		if not row:
			frappe.throw(_("This approver is not on the request."))
		if row.status not in OPEN_ROW:
			frappe.throw(_("{0} has already {1} this request, so {2}.").format(row.approver_name, row.status.lower(), refusal))
		return row

	def _unfinished_level(self, level: int) -> list:
		rows = [r for r in self.doc.approvers if r.level == level]
		if not any(r.status in OPEN_ROW for r in rows):
			frappe.throw(_("Level {0} is finished or not on the request.").format(level))
		return rows

	def _log_left_out(self, approvers: set[str]):
		"""The requester may drop anyone when editing a rejected request, but the history shows who."""
		for row in self.doc.approvers:
			if row.approver not in approvers:
				self._log("Approver Removed", row.level, row.approver_name)

	def _sort_rows(self):
		"""Keep levels 1..n with no gaps, and the table in level order."""
		levels = by_level(self.doc.approvers)
		self.doc.approvers = [row for rows in levels for row in rows]
		for number, rows in enumerate(levels, start=1):
			for row in rows:
				row.level = number
		for idx, row in enumerate(self.doc.approvers, start=1):
			row.idx = idx

	def _reset_rows(self):
		# A new round is signed afresh; the history log keeps who approved before.
		for row in self.doc.approvers:
			row.update({"status": "Waiting", "received_on": None, "action_on": None, "action_by": None, "remarks": None, **SIGNATURE_RESET})

	def _open_turns(self):
		"""Give the turn to everyone in the first level that still has someone to act."""
		still_open = [r for r in in_order(self.doc.approvers) if r.status in OPEN_ROW]
		self.doc.current_level = still_open[0].level if still_open else 0
		for row in still_open:
			if row.level == self.doc.current_level and row.status == "Waiting":
				row.update({"status": "Pending", "received_on": now_datetime()})

	def _close_turns(self):
		"""The round is over: nobody is asked to act any more."""
		for row in self.doc.approvers:
			if row.status == "Pending":
				row.status = "Waiting"
		self.doc.current_level = 0

	def _close_row(self, row, status: str, remarks: str | None):
		row.update({"status": status, "action_on": now_datetime(), "action_by": self.user, "remarks": remarks})

	def _log(self, action: str, level: int, remarks: str | None = None, on_behalf_of=None):
		actor = employee_of(self.user)
		behalf = ""
		if on_behalf_of and on_behalf_of.approver_user != self.user:
			behalf = f"{on_behalf_of.approver_name} ({on_behalf_of.approver})"
		self.doc.append("logs", {
			"action": action,
			"round": self.doc.round or 1,
			"level": level,
			"actor": self.user,
			"actor_name": actor.full_name if actor else self.user,
			"actor_employee": actor.name if actor else "",
			"on_behalf_of": behalf,
			"action_on": now_datetime(),
			"remarks": remarks,
		})

	def _save(self):
		self.doc.flags.ignore_permissions = True
		self.doc.save()


# ----------------------------------------------------------------------
# Lookups
# ----------------------------------------------------------------------


def employee_of(user: str):
	"""JH User Master record of a user (its name is the employee code)."""
	for filters in ({"user": user}, {"email": user}):
		emp = frappe.db.get_value(USER_MASTER, filters, ["name", "full_name", "user"], as_dict=True)
		if emp:
			return emp
	return None


def approver_info(employee: str):
	emp = frappe.db.get_value(
		USER_MASTER, {"name": employee, "active": 1}, ["name", "full_name", "user", "email"], as_dict=True
	)
	if not emp:
		frappe.throw(_("Employee {0} is not an active employee.").format(employee))
	emp.user = emp.user or (emp.email if emp.email and frappe.db.exists("User", emp.email) else None)
	if not emp.user:
		frappe.throw(_("{0} has no DigiTrack login, so they cannot approve.").format(emp.full_name or employee))
	problem = login_problem(emp.user)
	if problem:
		frappe.throw(_("{0} cannot approve: {1}. Please contact admin.").format(emp.full_name or employee, problem))
	return emp


def approver_problem(employee: str, user: str | None = None) -> str | None:
	"""Why this employee cannot act on a request now; None when they can. user: the login already on the request."""
	emp = frappe.db.get_value(USER_MASTER, {"name": employee, "active": 1}, ["user", "email"], as_dict=True)
	if not emp:
		return _("they are not an active employee")
	user = user or emp.user or emp.email
	if not user or not frappe.db.exists("User", user):
		return _("they have no DigiTrack login")
	return login_problem(user)
