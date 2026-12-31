# Copyright (c) 2026, Bytsolv and Contributors
# See license.txt

import base64
import io
import json
import zipfile
from types import SimpleNamespace
from unittest.mock import patch

import frappe
from frappe.tests.utils import FrappeTestCase
from openpyxl import Workbook, load_workbook
from PIL import Image
from pypdf import PdfReader, PdfWriter
from werkzeug.datastructures import FileStorage

from jh_digitrack.api import adhoc_approval, adhoc_attachment, adhoc_signature, adhoc_template
from jh_digitrack.api.adhoc_approval_export import build_workbook
from jh_digitrack.api.helpers import pdf_view
from jh_digitrack.api.helpers.adhoc_access import DIGISIGN_ROLE
from jh_digitrack.patches import adhoc_parallel_to_levels

REQUESTER, FIRST, SECOND, THIRD, FOURTH = USERS = [f"adhoc.test{i}@example.com" for i in range(5)]
CODES = {user: f"ADHOCT{i}" for i, user in enumerate(USERS)}
ONE_BY_ONE = ((FIRST,), (SECOND,))
TOGETHER = ((FIRST, SECOND),)
# Level 1 = A and B, level 2 = C, level 3 = D.
MIXED = ((FIRST, SECOND), (THIRD,), (FOURTH,))


def as_levels(groups, signers=(), names=()) -> list[dict]:
	return [
		{"name": names[i] if i < len(names) else "", "approvers": [{"employee": CODES[u], "sign": u in signers} for u in group]}
		for i, group in enumerate(groups)
	]


def pdf(password: str | None = None, width: int = 200) -> bytes:
	writer = PdfWriter()
	writer.add_blank_page(width, 200)
	if password:
		writer.encrypt(password)
	out = io.BytesIO()
	writer.write(out)
	return out.getvalue()


def docx(text: str) -> bytes:
	"""A minimal Word file with one paragraph."""
	parts = {
		"[Content_Types].xml": '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
			'<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
			'<Default Extension="xml" ContentType="application/xml"/>'
			'<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
		"_rels/.rels": '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
			'<Relationship Id="r1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
		"word/document.xml": '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
			f'<w:body><w:p><w:r><w:t>{text}</w:t></w:r></w:p></w:body></w:document>',
	}
	out = io.BytesIO()
	with zipfile.ZipFile(out, "w") as z:
		for name, xml in parts.items():
			z.writestr(name, xml)
	return out.getvalue()


def xlsx(text: str) -> bytes:
	book = Workbook()
	book.active["A1"] = text
	out = io.BytesIO()
	book.save(out)
	return out.getvalue()


def picture(kind: str, mode: str, **options) -> bytes:
	out = io.BytesIO()
	Image.new(mode, (120, 60), 30000 if mode == "I;16" else "navy").save(out, format=kind, **options)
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

	def make_employee(self, user: str, code: str, roles=(DIGISIGN_ROLE,)):
		frappe.get_doc({
			"doctype": "User", "email": user, "first_name": code, "send_welcome_email": 0, "user_type": "System User",
			"roles": [{"role": role} for role in roles],
		}).insert(ignore_permissions=True, ignore_if_duplicate=True)
		employee = frappe.new_doc("JH User Master")
		employee.update({"employee_code": code, "full_name": code, "email": user, "user": user, "active": 1})
		employee.name = code
		employee.db_insert()

	def draft(self, file_name="contract.pdf", content=None) -> str:
		return upload(adhoc_attachment.upload_draft, file_name, content or pdf())["name"]

	def send(self, levels=ONE_BY_ONE, signers=(), files=(), names=()):
		return frappe._dict(adhoc_approval.create_request(
			"Laptop", "Replacement", as_levels(levels, signers, names), files=list(files)))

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

	# Access

	def test_only_the_digisign_role_opens_digisign(self):
		outsider = "adhoc.outsider@example.com"
		frappe.set_user("Administrator")
		self.make_employee(outsider, "ADHOCX", roles=("JH Digitrack Member",))
		frappe.set_user(REQUESTER)
		self.assertNotIn("ADHOCX", [e.name for e in adhoc_approval.search_approvers("ADHOC")])
		self.assertIn(CODES[FIRST], [e.name for e in adhoc_approval.search_approvers("ADHOC")])
		levels = [{"name": "", "approvers": [{"employee": "ADHOCX", "sign": 0}]}]
		self.assertRaisesRegex(frappe.ValidationError, "no access to DigiSign", adhoc_approval.create_request, "a", "b", levels)
		name = self.send().name
		frappe.set_user(outsider)
		for method, args in (
			(adhoc_approval.get_counts, ()), (adhoc_approval.get_my_requests, ()), (adhoc_approval.get_request, (name,)),
			(adhoc_attachment.upload_draft, ()), (adhoc_attachment.view_pdf, (name, "x")),
			(adhoc_signature.get_my_signature, ()), (adhoc_template.list_templates, ()),
		):
			self.assertRaisesRegex(frappe.PermissionError, "no access to DigiSign", method, *args)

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

	def set_must_sign(self, detail, index: int, must_sign: int):
		return adhoc_approval.set_must_sign(detail["name"], detail["approvers"][index]["name"], must_sign)

	def test_requester_can_change_who_must_sign(self):
		detail = self.send(signers=[FIRST], files=[self.draft()])
		self.set_must_sign(detail, 1, 1)
		changed = self.set_must_sign(detail, 0, 0)
		self.assertEqual([r["sign_required"] for r in changed["approvers"]], [0, 1])
		self.assertEqual([r["action"] for r in changed["logs"]][-2:], ["Signature Requested", "Signature Waived"])
		self.assertEqual(self.act_as(FIRST, detail.name).current_level, 2)
		self.assertRaisesRegex(frappe.ValidationError, "must sign", self.act_as, SECOND, detail.name)

	def test_approver_cannot_change_who_must_sign(self):
		detail = self.send(signers=[FIRST], files=[self.draft()])
		frappe.set_user(FIRST)
		self.assertRaises(frappe.PermissionError, self.set_must_sign, detail, 0, 0)

	def test_must_sign_is_fixed_once_the_approver_acted(self):
		detail = self.send(files=[self.draft()])
		self.act_as(FIRST, detail.name)
		frappe.set_user(REQUESTER)
		self.assertRaisesRegex(frappe.ValidationError, "already approved", self.set_must_sign, detail, 0, 1)

	def test_asking_to_sign_later_needs_a_pdf(self):
		self.assertRaisesRegex(frappe.ValidationError, "none that opens", self.set_must_sign, self.send(), 0, 1)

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

	def test_requester_can_approve_and_sign_their_own_step(self):
		file = self.draft()
		detail = self.send(((FIRST,), (REQUESTER,)), signers=[REQUESTER], files=[file])
		self.assertFalse(detail.can_act)
		self.assertEqual(adhoc_approval.get_participation(), [])
		self.act_as(FIRST, detail.name)
		frappe.set_user(REQUESTER)
		self.assertEqual([(r.name, r.on_behalf_of) for r in adhoc_approval.get_participation()], [(detail.name, "")])
		self.assertEqual(adhoc_approval.get_counts()["awaiting_me"], 1)
		self.assertTrue(adhoc_approval.get_request(detail.name)["can_attach"])
		self.assertEqual(self.sign_as(REQUESTER, detail.name, file).status, "Approved")

	def test_requester_as_approver_still_cannot_act_for_others(self):
		self.delegate(FIRST, REQUESTER)
		name = self.send(((REQUESTER, FIRST),)).name
		detail = self.act_as(REQUESTER, name)
		self.assertEqual((self.statuses(detail), detail.can_act), (["Approved", "Pending"], False))
		self.assertRaises(frappe.PermissionError, adhoc_approval.act, name, "approve")

	def test_requester_can_be_found_added_and_reassigned_to(self):
		self.assertIn(CODES[REQUESTER], [e.name for e in adhoc_approval.search_approvers("ADHOC")])
		name = self.send().name
		self.assertEqual(self.reassign(FIRST, name, REQUESTER)["approvers"][0]["approver"], CODES[REQUESTER])
		self.assertEqual(self.act_as(REQUESTER, name).current_level, 2)
		frappe.set_user(REQUESTER)
		template = adhoc_template.save_template("With me", as_levels(((REQUESTER,),)))
		self.assertEqual(template["levels"][0]["approvers"][0]["employee"], CODES[REQUESTER])
		other = self.send().name
		self.assertEqual(adhoc_approval.add_approvers(other, [CODES[REQUESTER]])["approvers"][-1]["approver"], CODES[REQUESTER])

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

	# Levels

	def test_parallel_asks_everyone_at_once_and_needs_all(self):
		detail = self.send(TOGETHER)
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
		name = self.send(TOGETHER).name
		detail = self.act_as(SECOND, name, "reject", remarks="No budget")
		self.assertEqual((detail.status, self.statuses(detail)), ("Rejected", ["Waiting", "Rejected"]))
		frappe.set_user(FIRST)
		self.assertEqual(adhoc_approval.get_participation(), [])
		self.assertRaises(frappe.ValidationError, adhoc_approval.act, name, "approve")
		frappe.set_user(REQUESTER)
		again = adhoc_approval.resubmit(name, "Laptop", "Cheaper", levels=as_levels(TOGETHER))
		self.assertEqual(self.statuses(again), ["Pending", "Pending"])

	def test_parallel_added_and_removed_approvers(self):
		name = self.send(TOGETHER).name
		detail = adhoc_approval.add_approvers(name, [CODES[THIRD]], level=1)
		self.assertEqual(self.statuses(detail), ["Pending"] * 3)
		detail = adhoc_approval.remove_approver(name, detail["approvers"][0]["name"])
		self.assertEqual(self.statuses(detail), ["Pending"] * 2)

	def levels(self, detail) -> list[int]:
		return [r["level"] for r in detail["approvers"]]

	def requester_mail(self) -> list[str]:
		return [c.args[2].split(":")[0] for c in self.mail.call_args_list if c.args[1] == REQUESTER]

	def test_next_level_waits_for_everyone_in_the_level(self):
		detail = self.send(MIXED)
		self.assertEqual((self.levels(detail), self.statuses(detail)), ([1, 1, 2, 3], ["Pending", "Pending", "Waiting", "Waiting"]))
		detail = self.act_as(FIRST, detail.name)
		self.assertEqual((detail.current_level, self.statuses(detail)), (1, ["Approved", "Pending", "Waiting", "Waiting"]))
		self.assertEqual((self.mailed(), self.requester_mail()), ([{FIRST, SECOND}], []))
		detail = self.act_as(SECOND, detail.name)
		self.assertEqual((detail.current_level, self.statuses(detail)), (2, ["Approved", "Approved", "Pending", "Waiting"]))
		self.assertEqual((self.mailed()[-1], self.requester_mail()), ({THIRD}, ["Level 1 approved"]))
		self.act_as(THIRD, detail.name)
		self.assertEqual(self.act_as(FOURTH, detail.name).status, "Approved")

	def test_later_level_cannot_see_the_request_yet(self):
		name = self.send(MIXED).name
		frappe.set_user(THIRD)
		self.assertEqual(adhoc_approval.get_participation("all"), [])
		self.assertRaises(frappe.PermissionError, adhoc_approval.get_request, name)
		self.assertRaises(frappe.PermissionError, adhoc_approval.act, name, "approve")
		self.assertFalse(frappe.has_permission("JH Adhoc Request", "read", name))
		self.act_as(FIRST, name)
		self.act_as(SECOND, name)
		frappe.set_user(THIRD)
		self.assertEqual([r.name for r in adhoc_approval.get_participation("all")], [name])
		self.assertTrue(adhoc_approval.get_request(name)["can_act"])

	def test_rejection_in_a_level_rejects_and_can_be_resubmitted(self):
		name = self.send(MIXED).name
		self.act_as(FIRST, name)
		self.assertEqual(self.act_as(SECOND, name, "reject", remarks="No").status, "Rejected")
		frappe.set_user(REQUESTER)
		again = adhoc_approval.resubmit(name, "Laptop", "Cheaper", levels=as_levels(((FIRST,), (SECOND, THIRD))))
		self.assertEqual((self.levels(again), self.statuses(again)), ([1, 2, 2], ["Pending", "Waiting", "Waiting"]))

	def test_every_rejection_starts_again_at_level_1(self):
		name = self.send(MIXED).name
		for user in (FIRST, SECOND):
			self.act_as(user, name)
		self.assertEqual(self.act_as(THIRD, name, "reject", remarks="No").status, "Rejected")
		for round_no in (2, 3):
			frappe.set_user(REQUESTER)
			again = adhoc_approval.resubmit(name, "Laptop", "Cheaper", levels=as_levels(MIXED))
			self.assertEqual((again["round"], again["current_level"], self.statuses(again)), (round_no, 1, ["Pending", "Pending", "Waiting", "Waiting"]))
			self.act_as(FIRST, name, "reject", remarks="Still no")
		frappe.set_user(REQUESTER)
		self.assertEqual(adhoc_approval.cancel(name)["status"], "Cancelled")
		self.assertRaises(frappe.ValidationError, adhoc_approval.resubmit, name, "Laptop", "Again")

	def test_resubmit_can_leave_out_who_acted_and_history_shows_it(self):
		name = self.send(ONE_BY_ONE).name
		self.act_as(FIRST, name, "reject", remarks="No")
		frappe.set_user(REQUESTER)
		again = adhoc_approval.resubmit(name, "Laptop", "Cheaper", levels=as_levels(((SECOND,),)))
		self.assertEqual([r["approver"] for r in again["approvers"]], [CODES[SECOND]])
		removed = [log["remarks"] for log in again["logs"] if log["action"] == "Approver Removed"]
		self.assertEqual(removed, [frappe.db.get_value("JH User Master", CODES[FIRST], "full_name")])
		self.assertRaises(frappe.PermissionError, self.act_as, FIRST, name)

	def test_removing_the_last_one_to_act_in_a_level_opens_the_next(self):
		name = self.send(MIXED).name
		detail = self.act_as(FIRST, name)
		frappe.set_user(REQUESTER)
		detail = adhoc_approval.remove_approver(name, detail["approvers"][1]["name"])
		self.assertEqual((self.levels(detail), self.statuses(detail)), ([1, 2, 3], ["Approved", "Pending", "Waiting"]))
		self.assertEqual(self.mailed()[-1], {THIRD})

	def test_add_to_a_level_or_as_a_new_one(self):
		name = self.send(ONE_BY_ONE).name
		detail = adhoc_approval.add_approvers(name, [CODES[THIRD]], level=2)
		self.assertEqual(self.levels(detail), [1, 2, 2])
		detail = adhoc_approval.add_approvers(name, [CODES[FOURTH]], level_name="Legal")
		self.assertEqual((self.levels(detail), detail["approvers"][3]["level_name"]), ([1, 2, 2, 3], "Legal"))
		self.act_as(FIRST, name)
		frappe.set_user(SECOND)
		self.assertRaisesRegex(frappe.ValidationError, "finished", adhoc_approval.add_approvers, name, [CODES[FIRST]], level=1)

	def test_remove_a_level(self):
		name = self.send(MIXED).name
		detail = adhoc_approval.remove_level(name, 2)
		self.assertEqual(self.levels(detail), [1, 1, 2])
		self.act_as(FIRST, name)
		frappe.set_user(REQUESTER)
		self.assertRaisesRegex(frappe.ValidationError, "already acted", adhoc_approval.remove_level, name, 1)

	def test_approver_can_remove_only_whom_they_added(self):
		name = self.send().name
		frappe.set_user(FIRST)
		detail = adhoc_approval.add_approvers(name, json.dumps([CODES[THIRD]]))
		self.assertEqual([r["can_remove"] for r in detail["approvers"]], [False, False, True])
		self.assertRaises(frappe.PermissionError, adhoc_approval.remove_approver, name, detail["approvers"][1]["name"])
		self.assertEqual(len(adhoc_approval.remove_level(name, 3)["approvers"]), 2)

	def test_approver_cannot_remove_after_deciding(self):
		name = self.send().name
		frappe.set_user(FIRST)
		added = adhoc_approval.add_approvers(name, json.dumps([CODES[THIRD]]))["approvers"][2]["name"]
		self.assertFalse(any(r["can_remove"] for r in self.act_as(FIRST, name).approvers))
		self.assertRaises(frappe.PermissionError, adhoc_approval.remove_approver, name, added)

	def test_same_level_does_not_see_signatures_until_the_level_is_done(self):
		file = self.draft()
		name = self.send(MIXED, signers=(FIRST, SECOND), files=[file]).name
		note = json.dumps([{"file": file, "page": 0, "x": 0.1, "y": 0.1, "w": 0.3, "text": "Private note"}])
		self.sign_as(FIRST, name, file, comments=note)

		def seen_by(user):
			frappe.set_user(user)
			detail = adhoc_approval.get_request(name)
			return detail["approvers"][0], detail["attachments"][0]["signed_by"]

		row, signed_by = seen_by(SECOND)
		self.assertIsNone(row["signature"])
		self.assertNotIn("Private note", row["signature_comments"])
		self.assertTrue(json.loads(row["signature_placements"]))  # kept, so nobody signs on top of it
		self.assertEqual(signed_by, [])
		self.assertRaises(frappe.ValidationError, adhoc_signature.download_signed_copy, name, file)
		for user in (FIRST, REQUESTER):
			row, signed_by = seen_by(user)
			self.assertTrue(row["signature"])
			self.assertEqual(signed_by, [CODES[FIRST]])

		self.sign_as(SECOND, name, file)
		row, signed_by = seen_by(THIRD)
		self.assertTrue(row["signature"])
		self.assertIn("Private note", row["signature_comments"])
		self.assertEqual(signed_by, [CODES[FIRST], CODES[SECOND]])

	def test_level_names_and_signing_for_a_whole_level(self):
		detail = self.send(MIXED, files=[self.draft()], names=("Finance", "Legal"))
		self.assertEqual([r["level_name"] for r in detail.approvers], ["Finance", "Finance", "Legal", ""])
		detail = adhoc_approval.set_must_sign(detail.name, must_sign=1, level=1)
		self.assertEqual([r["sign_required"] for r in detail["approvers"]], [1, 1, 0, 0])
		detail = adhoc_approval.rename_level(detail["name"], 1, "Accounts")
		self.assertEqual([r["level_name"] for r in detail["approvers"]][:2], ["Accounts", "Accounts"])
		frappe.set_user(FIRST)
		self.assertRaises(frappe.PermissionError, adhoc_approval.rename_level, detail["name"], 1, "Mine")

	def test_bad_levels_are_refused(self):
		person = {"employee": CODES[FIRST]}
		for levels in ([], "x", [{"approvers": []}], [{"approvers": ["x"]}], [{"name": "n" * 61, "approvers": [person]}],
			[{"approvers": [person]}, {"approvers": [person]}]):
			self.assertRaises(frappe.ValidationError, adhoc_approval.create_request, "Laptop", "New", levels)

	def test_template_keeps_the_levels(self):
		saved = adhoc_template.save_template("Test levels", as_levels(MIXED, (THIRD,), ("Finance",)))
		self.assertEqual([(l["name"], [a["employee"] for a in l["approvers"]]) for l in saved["levels"]],
			[("Finance", [CODES[FIRST], CODES[SECOND]]), ("", [CODES[THIRD]]), ("", [CODES[FOURTH]])])
		self.assertTrue(saved["levels"][1]["approvers"][0]["sign"])

	def test_old_all_together_requests_become_one_level(self):
		name = self.send(ONE_BY_ONE).name
		frappe.db.set_value("JH Adhoc Request", name, "approval_mode", "Parallel")
		adhoc_parallel_to_levels.execute()
		self.assertEqual(self.levels(adhoc_approval.get_request(name)), [1, 1])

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
		self.act_as(FIRST, name)
		self.assertRaisesRegex(frappe.ValidationError, "already approved", self.reassign, SECOND, name, FIRST)

	def test_reassigning_needs_a_reason(self):
		name = self.send().name
		frappe.set_user(FIRST)
		self.assertRaises(frappe.ValidationError, adhoc_approval.reassign, name, CODES[THIRD], "  ")
		log = adhoc_approval.reassign(name, CODES[THIRD], "On leave")["logs"][-1]
		self.assertIn("On leave", log["remarks"])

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

	# Word and Excel files

	def test_word_file_can_be_signed_and_has_a_signed_pdf(self):
		file = self.draft("terms.docx", docx("Payment within thirty days"))
		detail = self.send(signers=[FIRST], files=[file])
		self.assertEqual(detail.attachments[0].pages, 1)
		self.sign_as(FIRST, detail.name, file)
		adhoc_signature.download_signed_copy(detail.name, file)
		self.assertEqual(frappe.response.filename, "terms - signed.pdf")
		first_page = PdfReader(io.BytesIO(frappe.response.filecontent)).pages[0].extract_text()
		self.assertIn("Payment within thirty days", first_page)
		self.assertIn(f"Emp ID: {CODES[FIRST]}", first_page)

	def test_excel_file_shows_as_pdf_and_is_converted_once(self):
		file = self.draft("budget.xlsx", xlsx("Budget 2027"))
		name = self.send(signers=[FIRST], files=[file]).name
		with patch("jh_digitrack.api.helpers.pdf_view.subprocess.run") as run:
			adhoc_attachment.view_pdf(name, file)
			run.assert_not_called()
		self.assertIn("Budget 2027", PdfReader(io.BytesIO(frappe.response.filecontent)).pages[0].extract_text())

	def test_png_and_jpeg_can_be_signed_and_have_a_signed_pdf(self):
		for file_name, kind, mode in (("scan.png", "PNG", "RGBA"), ("photo.JPG", "JPEG", "RGB"), ("grey.png", "PNG", "I;16")):
			with self.subTest(file_name):
				frappe.set_user(REQUESTER)
				file = self.draft(file_name, picture(kind, mode))
				detail = self.send(signers=[FIRST], files=[file])
				self.assertEqual(detail.attachments[0].pages, 1)
				self.sign_as(FIRST, detail.name, file)
				adhoc_signature.download_signed_copy(detail.name, file)
				self.assertEqual(frappe.response.filename, file_name.rsplit(".", 1)[0] + " - signed.pdf")
				first_page = PdfReader(io.BytesIO(frappe.response.filecontent)).pages[0]
				self.assertIn(f"Emp ID: {CODES[FIRST]}", first_page.extract_text())
				self.assertAlmostEqual(float(first_page.mediabox.width), 842, delta=2)  # A4, landscape

	def test_sideways_photo_and_transparent_image_convert_upright_on_white(self):
		sideways = Image.Exif()
		sideways[0x0112] = 6
		page = PdfReader(io.BytesIO(pdf_view._image_to_pdf(picture("JPEG", "RGB", exif=sideways)))).pages[0]
		self.assertGreater(page.mediabox.height, page.mediabox.width)
		self.assertEqual(pdf_view._on_white(Image.new("RGBA", (2, 2), (0, 0, 0, 0))).getpixel((0, 0)), (255, 255, 255))
		self.assertEqual(pdf_view._on_white(Image.new("I;16", (2, 2), 32768)).getpixel((0, 0)), (128, 128, 128))

	def test_damaged_image_cannot_be_signed(self):
		file = self.draft("broken.png", b"\x89PNG\r\n\x1a\n" + frappe.generate_hash().encode())
		self.assertRaisesRegex(frappe.ValidationError, "none that opens", self.send, signers=[FIRST], files=[file])

	# Files while deciding, and when resubmitting

	def test_approval_is_refused_when_the_files_changed_meanwhile(self):
		file = self.draft()
		name = self.send(files=[file]).name
		upload(adhoc_attachment.upload_attachment, "second.pdf", pdf(width=300), name=name)
		self.assertRaisesRegex(frappe.ValidationError, "files on this request changed", self.act_as, FIRST, name, files_seen=json.dumps([file]))
		seen = [a["name"] for a in adhoc_approval.get_request(name)["attachments"]]
		self.assertEqual(self.act_as(FIRST, name, files_seen=json.dumps(seen)).approvers[0]["status"], "Approved")

	def test_resubmit_leaves_out_files_whoever_attached_them(self):
		mine = self.draft()
		name = self.send(files=[mine]).name
		frappe.set_user(FIRST)
		theirs = upload(adhoc_attachment.upload_attachment, "note.pdf", pdf(width=300), name=name)[1]["name"]
		self.act_as(FIRST, name)
		self.act_as(SECOND, name, "reject", remarks="Wrong files")
		frappe.set_user(REQUESTER)
		new = self.draft("right.pdf", pdf(width=400))
		detail = adhoc_approval.resubmit(name, "Laptop", "Again", levels=as_levels(ONE_BY_ONE), files=[new], removed_files=[mine, theirs])
		self.assertEqual([a["name"] for a in detail["attachments"]], [new])
		self.assertFalse(frappe.db.exists("File", mine) or frappe.db.exists("File", theirs))
		self.assertEqual([log["action"] for log in detail["logs"]].count("Attachment Removed"), 2)

	def test_resubmit_cannot_drop_the_only_file_to_sign_or_a_file_of_another_request(self):
		file = self.draft()
		name = self.send(signers=(FIRST,), files=[file]).name
		self.act_as(FIRST, name, "reject", remarks="No")
		frappe.set_user(REQUESTER)
		other = self.draft("other.pdf", pdf(width=350))
		self.send(files=[other])
		args = (name, "Laptop", "Again")
		levels = as_levels(ONE_BY_ONE, signers=(FIRST,))
		self.assertRaises(frappe.DoesNotExistError, adhoc_approval.resubmit, *args, levels=levels, removed_files=[other])
		self.assertRaises(frappe.ValidationError, adhoc_approval.resubmit, *args, levels=levels, removed_files=[file])
		self.assertTrue(frappe.db.exists("File", file))

	def test_failed_conversion_is_not_repeated_on_every_refresh(self):
		with patch("jh_digitrack.api.helpers.pdf_view._convert", return_value=None) as convert:
			name = self.send(files=[self.draft("broken.docx", docx(frappe.generate_hash()))]).name
			for _ in range(3):
				adhoc_approval.get_request(name)
		self.assertEqual(convert.call_count, 1)

	# Delegates and handing over

	def delegate(self, delegator, to):
		doc = frappe.new_doc("JH Delegation")
		doc.update({"delegator": delegator, "delegate": to, "delegation_type": "Permanent", "status": "Active"})
		doc.name = f"TEST-{CODES[delegator]}-{CODES[to]}"
		doc.db_insert()

	def recipients(self, subject: str) -> list[str]:
		"""Everyone mailed with a subject that starts like this."""
		out = []
		for call in self.mail.call_args_list:
			if call.args[2].startswith(subject):
				out += call.args[1] if isinstance(call.args[1], list) else [call.args[1]]
		return sorted(out)

	def test_delegate_is_asked_too_but_not_without_access(self):
		self.delegate(FIRST, THIRD)
		self.delegate(FIRST, REQUESTER)
		self.delegate(FIRST, FOURTH)
		frappe.db.delete("Has Role", {"parent": FOURTH})
		frappe.clear_cache(user=FOURTH)
		self.send()
		self.assertEqual(self.recipients("Approval needed"), [FIRST, THIRD])

	def test_own_step_comes_before_a_delegated_one(self):
		self.delegate(FIRST, SECOND)
		name = self.send(TOGETHER).name
		self.assertEqual(self.statuses(self.act_as(SECOND, name)), ["Pending", "Approved"])
		detail = self.act_as(SECOND, name)
		self.assertEqual(detail.status, "Approved")
		self.assertTrue(detail.logs[-1]["on_behalf_of"].startswith(CODES[FIRST]))

	def test_reassigning_by_a_delegate_tells_the_approver_and_the_requester(self):
		self.delegate(FIRST, FOURTH)
		name = self.send().name
		self.mail.reset_mock()
		frappe.set_user(FOURTH)
		adhoc_approval.reassign(name, CODES[THIRD], "On leave")
		self.assertEqual(self.recipients("Reassigned"), [REQUESTER, FIRST])
		self.assertEqual(self.recipients("Approval needed"), [THIRD])

	def test_who_handed_over_does_not_see_the_level_signatures_yet(self):
		file = self.draft()
		name = self.send(((FIRST, SECOND), (THIRD,)), signers=(FIRST, SECOND), files=[file]).name
		self.sign_as(FIRST, name, file)
		frappe.set_user(SECOND)
		adhoc_approval.reassign(name, CODES[FOURTH], "On leave")
		self.assertIsNone(adhoc_approval.get_request(name)["approvers"][0]["signature"])
		frappe.set_user(REQUESTER)
		self.assertTrue(adhoc_approval.get_request(name)["approvers"][0]["signature"])

	def test_asked_approvers_are_told_about_removal_and_cancelling(self):
		detail = self.send(TOGETHER)
		self.mail.reset_mock()
		adhoc_approval.remove_approver(detail.name, detail.approvers[1]["name"])
		self.assertEqual(self.recipients("No longer needed"), [SECOND])
		adhoc_approval.cancel(detail.name)
		self.assertEqual(self.recipients("Cancelled"), [FIRST])

	def test_approvers_are_told_at_the_end_only_when_asked(self):
		levels = ((FIRST, REQUESTER), (SECOND,), (THIRD,))
		for notify, told in ((0, []), (1, [FIRST, SECOND])):
			self.mail.reset_mock()
			frappe.set_user(REQUESTER)
			name = adhoc_approval.create_request("Laptop", "Replacement", as_levels(levels), notify_approvers=notify)["name"]
			for user in (FIRST, REQUESTER, SECOND):
				self.act_as(user, name)
			self.assertEqual(self.recipients("Fully approved"), [])
			if notify:
				# Loses access after approving the last step: not told, the link would not open.
				with patch("jh_digitrack.api.helpers.adhoc_notify.login_problem", side_effect=lambda u: u == THIRD):
					self.act_as(THIRD, name)
			else:
				self.act_as(THIRD, name)
			self.assertEqual(self.recipients("Fully approved"), told)
			self.assertEqual(self.recipients("Your request was approved"), [REQUESTER])

	def test_resubmit_keeps_or_changes_telling_the_approvers(self):
		name = adhoc_approval.create_request("Laptop", "Replacement", as_levels(ONE_BY_ONE), notify_approvers=1)["name"]
		self.act_as(FIRST, name, "reject", remarks="No")
		self.assertEqual(self.recipients("Fully approved"), [])
		frappe.set_user(REQUESTER)
		self.assertEqual(adhoc_approval.resubmit(name, "Laptop", "Again")["notify_approvers"], 1)
		self.act_as(FIRST, name, "reject", remarks="No")
		frappe.set_user(REQUESTER)
		self.assertEqual(adhoc_approval.resubmit(name, "Laptop", "Again", notify_approvers=0)["notify_approvers"], 0)

	# Who can be an approver

	def test_disabled_login_cannot_be_chosen(self):
		frappe.db.set_value("User", FIRST, "enabled", 0)
		self.assertNotIn(CODES[FIRST], [e.name for e in adhoc_approval.search_approvers("ADHOC")])
		self.assertRaisesRegex(frappe.ValidationError, "login is disabled", self.send)

	def test_same_login_with_two_codes_is_one_approver(self):
		employee = frappe.new_doc("JH User Master")
		employee.update({"employee_code": "ADHOCDUP", "full_name": "Dup", "email": "dup@example.com", "user": FIRST, "active": 1})
		employee.name = "ADHOCDUP"
		employee.db_insert()
		levels = [{"name": "", "approvers": [{"employee": CODES[FIRST], "sign": 0}, {"employee": "ADHOCDUP", "sign": 0}]}]
		self.assertRaisesRegex(frappe.ValidationError, "already an approver", adhoc_approval.create_request, "a", "b", levels)

	def test_requester_and_templates_show_who_lost_access(self):
		adhoc_template.save_template("mine", as_levels(ONE_BY_ONE))
		name = self.send().name
		frappe.db.delete("Has Role", {"parent": FIRST})
		frappe.clear_cache(user=FIRST)
		problems = [r["problem"] for r in adhoc_approval.get_request(name)["approvers"]]
		self.assertIn("no access", problems[0])
		self.assertIsNone(problems[1])
		self.assertEqual(adhoc_template.list_templates()[0]["inactive_approvers"], [CODES[FIRST]])

	def test_digitrack_admin_reads_but_does_not_change_a_request(self):
		name = self.send().name
		frappe.set_user("Administrator")
		frappe.get_doc("User", FOURTH).add_roles("JH Digitrack Admin")
		frappe.set_user(FOURTH)
		self.assertEqual(adhoc_approval.get_request(name)["name"], name)
		doc = frappe.get_doc("JH Adhoc Request", name)
		doc.status = "Approved"
		self.assertRaises(frappe.PermissionError, doc.save)
		self.assertRaises(frappe.PermissionError, frappe.delete_doc, "JH Adhoc Request", name)

	# Text

	def test_text_is_kept_as_typed(self):
		text = "R&D from <Vendor> & <b>co</b>, a < b, &lt; stays"
		detail = adhoc_approval.create_request("Buy <item>", text, as_levels(ONE_BY_ONE))
		self.assertEqual((detail["subject"], detail["description"]), ("Buy <item>", text))
		self.assertNotIn("<", frappe.db.get_value("JH Adhoc Request", detail["name"], "description"))
		detail = self.act_as(FIRST, detail["name"], "reject", remarks=text)
		self.assertEqual((detail.approvers[0]["remarks"], detail.logs[-1]["remarks"]), (text, text))
		self.assertEqual(self.mail.call_args.args[2], f"Your request was rejected: Buy <item> ({detail.name})")
		self.assertNotIn("<Vendor>", self.mail.call_args.args[3])

	def test_excel_survives_formulas_and_control_characters(self):
		detail = adhoc_approval.create_request("=1+1", "pasted\x0btext", as_levels(ONE_BY_ONE))
		book = load_workbook(io.BytesIO(build_workbook([frappe.get_doc("JH Adhoc Request", detail["name"])])))
		row = book["Requests"][2]
		self.assertEqual((row[1].value, row[1].data_type, row[2].value), ("=1+1", "s", "pastedtext"))
