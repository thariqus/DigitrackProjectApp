# Copyright (c) 2026, Bytsolv and Contributors
# See license.txt

import base64
import io
import json
from types import SimpleNamespace
from unittest.mock import patch

import frappe
from frappe.tests.utils import FrappeTestCase
from PIL import Image
from pypdf import PdfReader, PdfWriter
from werkzeug.datastructures import FileStorage

from jh_digitrack.api import adhoc_approval, adhoc_attachment, adhoc_signature

REQUESTER, FIRST, SECOND, THIRD = (f"adhoc.test{i}@example.com" for i in range(4))
CODES = {user: f"ADHOCT{i}" for i, user in enumerate((REQUESTER, FIRST, SECOND, THIRD))}


def pdf(password: str | None = None, width: int = 200) -> bytes:
	writer = PdfWriter()
	writer.add_blank_page(width, 200)
	if password:
		writer.encrypt(password)
	out = io.BytesIO()
	writer.write(out)
	return out.getvalue()


def signature() -> str:
	out = io.BytesIO()
	Image.new("RGB", (60, 20), "black").save(out, format="PNG")
	return "data:image/png;base64," + base64.b64encode(out.getvalue()).decode()


def upload(method, file_name: str, content: bytes, **kwargs):
	request = SimpleNamespace(host="", files={"file": FileStorage(io.BytesIO(content), filename=file_name)})
	with patch.object(frappe.local, "request", request, create=True):
		return method(**kwargs)


class TestJHAdhocRequest(FrappeTestCase):
	def setUp(self):
		frappe.set_user("Administrator")
		mail = patch("jh_digitrack.api.helpers.adhoc_notify.send_notification_email")
		self.mail = mail.start()
		self.addCleanup(mail.stop)
		for user, code in CODES.items():
			self.make_employee(user, code)
		frappe.set_user(REQUESTER)

	def tearDown(self):
		frappe.set_user("Administrator")
		frappe.db.rollback()

	def make_employee(self, user: str, code: str):
		frappe.get_doc({
			"doctype": "User", "email": user, "first_name": code, "send_welcome_email": 0, "user_type": "System User",
		}).insert(ignore_permissions=True, ignore_if_duplicate=True)
		employee = frappe.new_doc("JH User Master")
		employee.update({"employee_code": code, "full_name": code, "email": user, "user": user, "active": 1})
		employee.name = code
		employee.db_insert()

	def draft(self, file_name="contract.pdf", content=None) -> str:
		return upload(adhoc_attachment.upload_draft, file_name, content or pdf())["name"]

	def send(self, approvers=(FIRST, SECOND), signers=(), files=(), mode="Sequential"):
		return frappe._dict(adhoc_approval.create_request(
			"Laptop", "Replacement", [CODES[a] for a in approvers],
			signers=[CODES[s] for s in signers], files=list(files), approval_mode=mode))

	def act_as(self, user, name, action="approve", **kwargs):
		frappe.set_user(user)
		return frappe._dict(adhoc_approval.act(name, action, **kwargs))

	def sign_as(self, user, name, file, **kwargs):
		place = [{"file": file, "page": 0, "x": 0.5, "y": 0.5, "w": 0.3, "h": 0.1}]
		return self.act_as(user, name, signature=signature(), placements=json.dumps(place), **kwargs)

	def statuses(self, detail) -> list[str]:
		return [r["status"] for r in detail["approvers"]]

	def mailed(self) -> list:
		"""Recipients of the "Approval needed" emails so far."""
		return [set(c.args[1]) for c in self.mail.call_args_list if c.args[2].startswith("Approval needed")]

	# Files through Frappe's own File API

	def test_requester_cannot_change_request_file_directly(self):
		file = self.draft()
		self.send(files=[file])
		self.assertRaises(frappe.PermissionError, frappe.delete_doc, "File", file)
		for change in ({"is_private": 0}, {"attached_to_doctype": None, "attached_to_name": None}):
			doc = frappe.get_doc("File", file)
			doc.update(change)
			self.assertRaises(frappe.PermissionError, doc.save)

	def test_making_a_copy_public_does_not_expose_request_file(self):
		self.send(files=[self.draft()])
		copy = frappe.get_doc("File", self.draft())
		copy.is_private = 0
		self.assertRaises(frappe.PermissionError, copy.save)

	def test_other_user_cannot_attach_to_request(self):
		name = self.send().name
		frappe.set_user(THIRD)
		link = {"attached_to_doctype": "JH Adhoc Request", "attached_to_name": name}
		new = frappe.get_doc({"doctype": "File", "file_name": "x.pdf", "is_private": 1, "content": pdf(), **link})
		self.assertRaises(frappe.PermissionError, new.insert)
		own = frappe.get_doc("File", self.draft())
		own.update(link)
		self.assertRaises(frappe.PermissionError, own.save)

	def test_other_files_keep_frappe_rules(self):
		file = self.draft()
		frappe.delete_doc("File", file)
		self.assertFalse(frappe.db.exists("File", file))

	def test_cannot_send_someone_elses_draft(self):
		file = self.draft()
		frappe.set_user(THIRD)
		self.assertRaises(frappe.PermissionError, self.send, files=[file])

	# Signing

	def test_signer_must_place_signature_on_a_pdf(self):
		file = self.draft()
		name = self.send(signers=[FIRST], files=[file]).name
		with self.assertRaisesRegex(frappe.ValidationError, "Place your signature"):
			self.act_as(FIRST, name, signature=signature(), placements="[]")
		self.assertEqual(self.sign_as(FIRST, name, file).current_level, 2)

	def test_can_sign_when_a_text_file_is_attached_too(self):
		file = self.draft()
		name = self.send(signers=[FIRST], files=[file, self.draft("prices.csv", b"item,price\npen,2\n")]).name
		self.assertEqual(self.sign_as(FIRST, name, file).current_level, 2)

	def test_signing_request_needs_a_pdf_and_is_not_announced_without_it(self):
		self.assertRaisesRegex(frappe.ValidationError, "none that opens", self.send, signers=[FIRST])
		word = self.draft("terms.docx", b"PK\x03\x04 not a pdf")
		self.assertRaisesRegex(frappe.ValidationError, "none that opens", self.send, signers=[FIRST], files=[word])
		self.mail.assert_not_called()

	def test_added_approver_can_be_asked_to_sign(self):
		name = self.send(files=[self.draft()]).name
		detail = adhoc_approval.add_approvers(name, [CODES[THIRD]], signers=[CODES[THIRD]])
		self.assertEqual([r["sign_required"] for r in detail["approvers"]], [0, 0, 1])

	def test_added_signer_needs_a_pdf(self):
		name = self.send().name
		self.assertRaisesRegex(frappe.ValidationError, "none that opens", adhoc_approval.add_approvers,
			name, [CODES[THIRD]], signers=[CODES[THIRD]])

	def test_last_pdf_to_sign_cannot_be_removed(self):
		file, word = self.draft(), self.draft("terms.docx", b"PK\x03\x04 not a pdf")
		detail = self.send(signers=[FIRST], files=[file, word])
		self.assertEqual({f.name: f.can_remove for f in detail.attachments}, {file: False, word: True})
		self.assertRaises(frappe.ValidationError, adhoc_attachment.remove_attachment, detail.name, file)
		adhoc_attachment.remove_attachment(detail.name, word)

	def test_password_protected_pdf_is_refused(self):
		self.assertRaisesRegex(frappe.ValidationError, "password", self.draft, content=pdf("secret"))

	# Who may approve, and what they approved

	def test_requester_cannot_approve_through_delegation(self):
		frappe.get_doc({
			"doctype": "JH Delegation", "delegator": FIRST, "delegate": REQUESTER,
			"delegation_type": "Permanent", "status": "Active",
		}).db_insert()
		detail = self.send()
		self.assertFalse(detail.can_act)
		self.assertNotIn(detail.name, [r.name for r in adhoc_approval.get_participation()])
		self.assertRaises(frappe.PermissionError, adhoc_approval.act, detail.name, "approve")

	def test_other_delegate_can_still_approve(self):
		frappe.get_doc({
			"doctype": "JH Delegation", "delegator": FIRST, "delegate": THIRD,
			"delegation_type": "Permanent", "status": "Active",
		}).db_insert()
		self.assertEqual(self.act_as(THIRD, self.send().name).current_level, 2)

	def test_files_are_fixed_once_someone_approves(self):
		file = self.draft()
		name = self.send(files=[file]).name
		self.assertTrue(adhoc_approval.get_request(name)["can_attach"])
		self.act_as(FIRST, name)
		frappe.set_user(REQUESTER)
		self.assertRaises(frappe.PermissionError, upload, adhoc_attachment.upload_attachment, "b.pdf", pdf(), name=name)
		self.assertRaises(frappe.PermissionError, adhoc_attachment.remove_attachment, name, file)

	def test_current_approver_can_add_and_remove_own_file(self):
		name = self.send().name
		self.act_as(FIRST, name)
		frappe.set_user(SECOND)
		files = upload(adhoc_attachment.upload_attachment, "note.pdf", pdf(), name=name)
		self.assertTrue(files[0].can_remove)
		self.assertEqual(adhoc_attachment.remove_attachment(name, files[0].name), [])

	def test_resubmit_opens_files_again(self):
		file = self.draft()
		name = self.send(files=[file]).name
		self.act_as(FIRST, name)
		self.act_as(SECOND, name, "reject", remarks="Wrong file")
		frappe.set_user(REQUESTER)
		new = self.draft("fixed.pdf", pdf(width=300))
		detail = adhoc_approval.resubmit(name, "Laptop", "Fixed", files=[new])
		self.assertEqual({f.name for f in detail["attachments"]}, {file, new})
		self.assertEqual(len(adhoc_attachment.remove_attachment(name, file)), 1)

	# Parallel approval

	def test_parallel_asks_everyone_at_once_and_needs_all(self):
		detail = self.send(mode="Parallel")
		self.assertEqual(self.statuses(detail), ["Pending", "Pending"])
		self.assertEqual(self.mailed(), [{FIRST, SECOND}])
		detail = self.act_as(SECOND, detail.name)
		self.assertEqual((detail.status, self.statuses(detail)), ("Pending", ["Pending", "Approved"]))
		self.assertEqual(self.act_as(FIRST, detail.name).status, "Approved")
		self.assertEqual(len(self.mailed()), 1)

	def test_sequential_asks_one_at_a_time(self):
		detail = self.send()
		self.assertEqual(self.statuses(detail), ["Pending", "Waiting"])
		self.act_as(FIRST, detail.name)
		self.assertEqual(self.mailed(), [{FIRST}, {SECOND}])

	def test_one_rejection_closes_a_parallel_round(self):
		name = self.send(mode="Parallel").name
		detail = self.act_as(SECOND, name, "reject", remarks="No budget")
		self.assertEqual((detail.status, self.statuses(detail)), ("Rejected", ["Waiting", "Rejected"]))
		frappe.set_user(FIRST)
		self.assertEqual(adhoc_approval.get_participation(), [])
		self.assertRaises(frappe.ValidationError, adhoc_approval.act, name, "approve")
		frappe.set_user(REQUESTER)
		again = adhoc_approval.resubmit(name, "Laptop", "Cheaper", approvers=[CODES[FIRST], CODES[SECOND]])
		self.assertEqual(self.statuses(again), ["Pending", "Pending"])

	def test_parallel_added_and_removed_approvers(self):
		name = self.send(mode="Parallel").name
		detail = adhoc_approval.add_approvers(name, [CODES[THIRD]])
		self.assertEqual(self.statuses(detail), ["Pending"] * 3)
		detail = adhoc_approval.remove_approver(name, detail["approvers"][0]["name"])
		self.assertEqual(self.statuses(detail), ["Pending"] * 2)

	def test_unknown_mode_is_refused(self):
		self.assertRaises(frappe.ValidationError, self.send, mode="Random")

	# Reassign

	def reassign(self, user, name, to):
		frappe.set_user(user)
		return adhoc_approval.reassign(name, CODES[to], "On leave")

	def test_reassigned_approver_takes_over_the_step(self):
		name = self.send(signers=[FIRST], files=[self.draft()]).name
		detail = self.reassign(FIRST, name, THIRD)
		row = detail["approvers"][0]
		self.assertEqual((row["approver"], row["status"], row["sign_required"], row["reassigned_from"]), (CODES[THIRD], "Pending", 1, CODES[FIRST]))
		self.assertEqual(self.mailed()[-1], {THIRD})
		self.assertRaises(frappe.PermissionError, adhoc_approval.act, name, "approve")
		self.assertEqual([(r.name, r.my_status) for r in adhoc_approval.get_participation("all")], [(name, "Reassigned")])
		self.assertFalse(adhoc_approval.get_request(name)["can_act"])

	def test_cannot_reassign_to_someone_on_the_request(self):
		name = self.send().name
		self.assertRaisesRegex(frappe.ValidationError, "already an approver", self.reassign, FIRST, name, SECOND)
		self.assertRaisesRegex(frappe.ValidationError, "raised this request", self.reassign, FIRST, name, REQUESTER)
		self.act_as(FIRST, name)
		self.assertRaisesRegex(frappe.ValidationError, "already approved", self.reassign, SECOND, name, FIRST)

	def test_only_the_approver_in_turn_can_reassign(self):
		name = self.send().name
		for user in (REQUESTER, SECOND):
			self.assertRaises(frappe.PermissionError, self.reassign, user, name, THIRD)

	# Comments and the signed copy

	def test_signed_copy_shows_who_signed_and_comments_but_no_hash(self):
		file = self.draft(content=pdf(width=400))
		name = self.send(signers=[FIRST], files=[file]).name
		note = [{"file": file, "page": 0, "x": 0.1, "y": 0.1, "w": 0.5, "text": "Check clause 4"}]
		self.sign_as(FIRST, name, file, comments=json.dumps(note))
		adhoc_signature.download_signed_copy(name, file)
		pages = [p.extract_text() for p in PdfReader(io.BytesIO(frappe.response.filecontent)).pages]
		for text in (CODES[FIRST], f"Emp ID: {CODES[FIRST]}", "Check clause 4"):
			self.assertIn(text, pages[0])
		self.assertIn("Check clause 4", pages[1])
		self.assertNotIn("SHA", pages[1])

	def test_bad_comments_are_refused(self):
		file = self.draft()
		name = self.send(signers=[FIRST], files=[file]).name
		good = {"file": file, "page": 0, "x": 0.1, "y": 0.1, "w": 0.5, "text": "ok"}
		for change in ({"text": " "}, {"text": "x" * 501}, {"page": 5}, {"page": "a"}, {"x": 0.9}):
			self.assertRaises(frappe.ValidationError, self.sign_as, FIRST, name, file, comments=json.dumps([{**good, **change}]))
