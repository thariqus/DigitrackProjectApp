"""Ad-hoc approval flow: the requester picks the approvers; each level approves in turn.

Rules
- Sequential: approvers act one level at a time. Level 1 is Pending first; the rest wait.
- Parallel: every approver is Pending at once and acts in any order; all of them must approve.
- Approve moves the request to the next level; the last approval closes it as Approved
  and submits it, so it can no longer change.
- Reject closes the round as Rejected. The requester can then resubmit (a new round that
  starts again at level 1) or cancel.
- The requester, or the approver whose turn it is, can add approvers at any time while the
  request is Pending. The requester can remove an approver who has not acted yet.
- With "sort by hierarchy", approvers who have not acted yet are ordered by the reporting
  hierarchy: most junior first, most senior last.
- Someone who holds an active JH Delegation from the approver can act for them, except the
  requester: nobody approves their own request.
- The approver whose turn it is can reassign their step to someone who is not on the request yet.
- Files are fixed once someone approves. Only the approver whose turn it is can still add one;
  to change the rest, the request is rejected and resubmitted.
- An approver who must sign places their signature on at least one attached PDF.
"""

import frappe
from frappe import _
from frappe.utils import now_datetime

from jh_digitrack.api.helpers.delegation import resolve_effective_user
from jh_digitrack.api.helpers.adhoc_signature import RowSigner, has_pdf_to_sign
from jh_digitrack.api.helpers.org_hierarchy import OrgHierarchy

REQUEST = "JH Adhoc Request"
USER_MASTER = "JH User Master"
ADMIN_ROLES = {"System Manager", "JH Digitrack Admin"}
OPEN_ROW = ("Waiting", "Pending")
MODES = ("Sequential", "Parallel")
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

	def start(self, approvers: list[str], signers: list[str] | None = None):
		"""Fill a new request's approvers and open the first turn. The caller inserts the doc."""
		self.doc.status = "Pending"
		self.doc.round = 1
		self.doc.requested_on = now_datetime()
		self._append_approvers(approvers)
		self._set_signers(signers or [])
		self._log("Requested", level=0)
		self._open_turns()

	def approve(self, remarks: str | None, signature: str | None = None, placements=None, comments=None):
		row = self._require_turn()
		if row.sign_required and not signature:
			frappe.throw(_("You must sign this request to approve it."))
		if row.sign_required and not has_pdf_to_sign(self.doc.name):
			frappe.throw(_("There is no PDF to sign. Ask the requester to attach one, or reject the request so they can add it."))
		self._close_row(row, "Approved", remarks)
		if signature:
			placed = RowSigner(self.doc, row, self.user).sign(signature, placements, comments)
			if row.sign_required and not placed:
				frappe.throw(_("Place your signature on at least one PDF to approve."))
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

	def add_approvers(self, approvers: list[str], signers: list[str] | None = None):
		if self.doc.status != "Pending":
			frappe.throw(_("Approvers can be added only while the request is pending."))
		if not (self.is_requester() or self._my_turn_row()):
			frappe.throw(_("Only the requester or the approver whose turn it is can add approvers."), frappe.PermissionError)
		added = self._append_approvers(approvers)
		self._mark_signers(added, signers or [])
		if signers:
			self.require_pdf_to_sign()
		for row in added:
			self._log("Approver Added", row.level, row.approver_name)
		self._resort_open_rows()
		self._open_turns()
		self._save()

	def reassign(self, employee: str, remarks: str | None):
		"""Hand my turn to another employee, who then approves in my place."""
		row = self._require_turn()
		info = approver_info(employee)
		self._require_new_approver(info)
		self._log("Reassigned", row.level, " | ".join(filter(None, [f"{row.approver_name} to {info.full_name}", remarks])), on_behalf_of=row)
		row.update({
			"reassigned_from": row.approver_name, "approver": info.name, "approver_name": info.full_name,
			"approver_user": info.user, "added_by": self.user, "received_on": now_datetime(),
		})
		self._save()

	def _require_new_approver(self, info):
		"""Nobody may hold two steps, so a reassigned step cannot go to someone already on the request."""
		if info.user == self.doc.requester_user:
			frappe.throw(_("{0} raised this request, so they cannot approve it.").format(info.full_name))
		listed = next((r for r in self.doc.approvers if info.name == r.approver or info.user == r.approver_user), None)
		if not listed:
			return
		if listed.status in OPEN_ROW:
			frappe.throw(_("{0} is already an approver on this request. Choose someone else.").format(info.full_name))
		frappe.throw(_("{0} has already {1} this request. Choose someone else.").format(info.full_name, listed.status.lower()))

	def remove_approver(self, row_name: str):
		"""Remove an approver who has not acted yet, even if it is their turn.

		Someone who approved or rejected stays: their decision is part of the record.
		At least one approver must be left to act, so removing people can never
		approve a request on its own.
		"""
		self._require_requester()
		if self.doc.status != "Pending":
			frappe.throw(_("Approvers can be removed only while the request is pending."))
		row = next((r for r in self.doc.approvers if r.name == row_name), None)
		if not row:
			frappe.throw(_("This approver is not on the request."))
		if row.status not in OPEN_ROW:
			frappe.throw(_("{0} has already {1} this request, so they cannot be removed.").format(
				row.approver_name, row.status.lower()))
		if sum(r.status in OPEN_ROW for r in self.doc.approvers) == 1:
			frappe.throw(_("{0} is the last approver still to act. Add another approver before removing them.").format(
				row.approver_name))
		self.doc.remove(row)
		self._log("Approver Removed", row.level, row.approver_name)
		self._renumber()
		self._open_turns()
		self._save()

	def resubmit(self, changes: dict, approvers: list[str] | None, signers: list[str] | None = None):
		self._require_requester()
		if self.doc.status != "Rejected":
			frappe.throw(_("Only a rejected request can be resubmitted."))
		self.doc.update(changes)
		self.doc.round = (self.doc.round or 1) + 1
		self.doc.status = "Pending"
		if approvers is not None:
			self._require_acted_kept(approvers)
			self.doc.set("approvers", [])
			self._append_approvers(approvers)
		else:
			self._reset_rows()
		if signers is not None:
			self._set_signers(signers)
		self._log("Resubmitted", 0)
		self._resort_open_rows()
		self._open_turns()
		self._save()

	def require_pdf_to_sign(self):
		if self.has_signers_left() and not has_pdf_to_sign(self.doc.name):
			frappe.throw(_("Approvers sign on a PDF, and this request has none that opens. Attach a PDF, or turn off Approvers must sign."))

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
		return any(self._acts_for(r) for r in self.doc.approvers) or self._reassigned_a_step()

	def _reassigned_a_step(self) -> bool:
		return any(log.action == "Reassigned" and log.actor == self.user for log in self.doc.logs)

	def is_parallel(self) -> bool:
		return self.doc.approval_mode == "Parallel"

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
		if self.is_requester():
			return not any(r.status == "Approved" for r in self.doc.approvers)
		return bool(self._my_turn_row())

	def has_signers_left(self) -> bool:
		return any(r.sign_required and r.status in OPEN_ROW for r in self.doc.approvers)

	def _my_turn_row(self):
		return next((r for r in self.doc.approvers if r.status == "Pending" and self._acts_for(r)), None)

	def _acts_for(self, row) -> bool:
		if self.is_requester():
			return False  # a delegation must not let someone approve their own request
		if row.approver_user == self.user:
			return True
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

	def _append_approvers(self, approvers: list[str]) -> list:
		existing = {r.approver for r in self.doc.approvers if r.status in OPEN_ROW}
		next_level = max((r.level for r in self.doc.approvers), default=0) + 1
		added = []
		for emp in approvers:
			if emp in existing:
				frappe.throw(_("{0} is already an approver on this request.").format(emp))
			info = approver_info(emp)
			if info.user == self.doc.requester_user:
				frappe.throw(_("You cannot approve your own request."))
			added.append(self.doc.append("approvers", {
				"level": next_level,
				"approver": info.name,
				"approver_name": info.full_name,
				"approver_user": info.user,
				"status": "Waiting",
				"added_by": self.user,
			}))
			existing.add(emp)
			next_level += 1
		return added

	def _set_signers(self, signers: list[str]):
		self._mark_signers(self.doc.approvers, signers)

	def _mark_signers(self, rows: list, signers: list[str]):
		"""Mark who of these must sign; the others approve without a signature."""
		if set(signers) - {r.approver for r in rows}:
			frappe.throw(_("Only approvers on the request can be asked to sign."))
		for row in rows:
			row.sign_required = int(row.approver in signers)

	def _require_acted_kept(self, approvers: list[str]):
		"""Who approved or rejected in the last round stays on the request when it is resubmitted."""
		dropped = [r.approver_name for r in self.doc.approvers
			if r.status in ("Approved", "Rejected") and r.approver not in approvers]
		if dropped:
			frappe.throw(_("{0} already acted on this request and cannot be removed.").format(", ".join(dropped)))

	def _resort_open_rows(self):
		"""Reorder not-yet-reached approvers by hierarchy, keeping the levels they occupy."""
		if not self.doc.sort_by_hierarchy:
			return
		waiting = [r for r in self.doc.approvers if r.status == "Waiting"]
		order = OrgHierarchy().sort_junior_first([r.approver for r in waiting])
		levels = sorted(r.level for r in waiting)
		by_emp = {r.approver: r for r in waiting}
		for level, emp in zip(levels, order):
			by_emp[emp].level = level
		self._renumber()

	def _renumber(self):
		"""Keep levels 1..n with no gaps, and the table in level order."""
		rows = sorted(self.doc.approvers, key=lambda r: r.level)
		for i, row in enumerate(rows, start=1):
			row.level = i
			row.idx = i
		self.doc.approvers = rows
		pending = next((r for r in rows if r.status == "Pending"), None)
		self.doc.current_level = pending.level if pending else self.doc.current_level

	def _reset_rows(self):
		# A new round is signed afresh; the history log keeps who approved before.
		for row in self.doc.approvers:
			row.update({"status": "Waiting", "received_on": None, "action_on": None, "action_by": None, "remarks": None, **SIGNATURE_RESET})

	def _open_turns(self):
		"""Give the turn to everyone waiting (parallel), or to the next one when nobody has it (sequential)."""
		rows = sorted(self.doc.approvers, key=lambda r: r.level)
		waiting = [r for r in rows if r.status == "Waiting"]
		if not self.is_parallel():
			waiting = [] if any(r.status == "Pending" for r in rows) else waiting[:1]
		for row in waiting:
			row.update({"status": "Pending", "received_on": now_datetime()})
		self.doc.current_level = next((r.level for r in rows if r.status == "Pending"), 0)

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
	return emp
