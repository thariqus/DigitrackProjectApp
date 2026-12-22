"""Drawn e-signatures for ad-hoc approvals.

A signature is a small PNG the approver draws or uploads once (JH User Signature) and confirms
on each approval. Signing records on the approver row: the image as it was then, the time, the
IP address, every attached file with its SHA-256, where the signature goes on each PDF, and a
hash over all of it. A file that was signed cannot be removed, so the record stays checkable.
"""

import base64
import hashlib
import io
import json

import frappe
from frappe import _
from frappe.utils import flt, now_datetime
from PIL import Image, UnidentifiedImageError
from pypdf import PdfReader
from pypdf.errors import DependencyError, PyPdfError

REQUEST = "JH Adhoc Request"
USER_SIGNATURE = "JH User Signature"
MAX_IMAGE_BYTES = 500 * 1024
IMAGE_BOX = (600, 240)  # largest stored size; the image is scaled down to fit
MAX_PLACEMENTS = 30
MAX_COMMENT_LENGTH = 500


# ---------------------------------------------------------------------------
# Signature image
# ---------------------------------------------------------------------------


def clean_signature(data_url: str) -> str:
	"""Decode, check and re-encode a signature image; returns a PNG data URL.

	Re-encoding through Pillow drops anything that is not pixels (metadata, scripts in SVG
	are not accepted at all), and caps the size.
	"""
	if not isinstance(data_url, str) or not data_url.startswith(("data:image/png;base64,", "data:image/jpeg;base64,")):
		frappe.throw(_("The signature must be a PNG or JPEG image."))
	try:
		raw = base64.b64decode(data_url.split(",", 1)[1], validate=True)
	except ValueError:
		frappe.throw(_("The signature image could not be read."))
	if len(raw) > MAX_IMAGE_BYTES:
		frappe.throw(_("The signature image is too large (max 500 KB)."))
	try:
		img = Image.open(io.BytesIO(raw))
		img.verify()
		img = Image.open(io.BytesIO(raw)).convert("RGBA")
	except (UnidentifiedImageError, OSError):
		frappe.throw(_("The signature image could not be read."))
	if _is_blank(img):
		frappe.throw(_("The signature is empty. Draw or upload your signature."))
	img.thumbnail(IMAGE_BOX)
	out = io.BytesIO()
	img.save(out, format="PNG", optimize=True)
	return "data:image/png;base64," + base64.b64encode(out.getvalue()).decode()


def image_bytes(data_url: str) -> bytes:
	return base64.b64decode(data_url.split(",", 1)[1])


def saved_signature(user: str) -> str | None:
	return frappe.db.get_value(USER_SIGNATURE, user, "signature")


def _is_blank(img: Image.Image) -> bool:
	"""True when every pixel is transparent or near white."""
	white = Image.new("RGBA", img.size, (255, 255, 255, 255))
	flat = Image.alpha_composite(white, img).convert("L")
	return flat.getextrema()[0] > 235


# ---------------------------------------------------------------------------
# Signing an approver row
# ---------------------------------------------------------------------------


class RowSigner:
	"""Fills the signature fields of one approver row when they approve."""

	def __init__(self, doc, row, user: str):
		self.doc, self.row, self.user = doc, row, user

	def sign(self, signature: str, placements, comments=None) -> list[dict]:
		"""Record the signature; returns where it was placed."""
		image = clean_signature(signature)
		files = attached_files(self.doc.name)
		placed = self._placements(placements, files)
		notes = self._comments(comments, files)
		signed_on = now_datetime()
		self.row.update({
			"signature": image,
			"signed_on": signed_on,
			"signed_ip": getattr(frappe.local, "request_ip", None) or "",
			"signed_files": json.dumps([{k: f[k] for k in ("file", "file_name", "sha256")} for f in files]),
			"signature_placements": json.dumps(placed),
			"signature_comments": json.dumps(notes),
		})
		self.row.signature_hash = signature_hash(self.doc.name, self.row, files)
		return placed

	def _placements(self, placements, files: list[dict]) -> list[dict]:
		pdfs = {f["file"]: f for f in files if f["is_pdf"]}
		return [self._placement(p, pdfs) for p in _parse_boxes(placements)]

	def _comments(self, comments, files: list[dict]) -> list[dict]:
		pdfs = {f["file"]: f for f in files if f["is_pdf"]}
		return [self._comment(c, pdfs) for c in _parse_boxes(comments)]

	def _comment(self, c, pdfs: dict) -> dict:
		page = self._page(c, pdfs)
		text = str(c.get("text") or "").strip()
		if not text:
			frappe.throw(_("Write the comment, or remove its box."))
		if len(text) > MAX_COMMENT_LENGTH:
			frappe.throw(_("A comment can have at most {0} characters.").format(MAX_COMMENT_LENGTH))
		x, y, w = (flt(c.get(k), 4) for k in ("x", "y", "w"))
		if w < 0.05 or x < 0 or not 0 <= y < 1 or x + w > 1.0001:
			frappe.throw(_("A comment is placed outside the page."))
		return {"file": c["file"], "page": page, "x": x, "y": y, "w": w, "text": text}

	def _page(self, p, pdfs: dict) -> int:
		"""The page of a signature or comment box, checked against the PDF it is on."""
		if not isinstance(p, dict) or p.get("file") not in pdfs:
			frappe.throw(_("A signature can be placed only on a PDF attached to this request."))
		page = p.get("page")
		if not isinstance(page, int) or not 0 <= page < pdfs[p["file"]]["pages"]:
			frappe.throw(_("That page does not exist in {0}.").format(pdfs[p["file"]]["file_name"]))
		return page

	def _placement(self, p, pdfs: dict) -> dict:
		page = self._page(p, pdfs)
		x, y, w, h = (flt(p.get(k), 4) for k in ("x", "y", "w", "h"))
		if w < 0.02 or h < 0.01 or x < 0 or y < 0 or x + w > 1.0001 or y + h > 1.0001:
			frappe.throw(_("A signature is placed outside the page."))
		return {"file": p["file"], "page": page, "x": x, "y": y, "w": w, "h": h}


def _parse_boxes(boxes) -> list:
	if isinstance(boxes, str):
		try:
			boxes = json.loads(boxes or "[]")
		except ValueError:
			frappe.throw(_("Signature positions are not valid."))
	boxes = boxes or []
	if not isinstance(boxes, list) or len(boxes) > MAX_PLACEMENTS:
		frappe.throw(_("Signature positions are not valid."))
	return boxes


def signature_hash(request: str, row, files: list[dict]) -> str:
	"""SHA-256 over who signed what and when; recomputing it later shows nothing was changed."""
	parts = [
		request, row.approver, row.action_by or "", str(row.signed_on),
		hashlib.sha256(image_bytes(row.signature)).hexdigest(),
		*sorted(f"{f['file']}:{f['sha256']}" for f in files),
		row.signature_placements, row.signature_comments,
	]
	return hashlib.sha256("|".join(parts).encode()).hexdigest()


def attached_files(request: str) -> list[dict]:
	"""Every file on the request with its SHA-256; PDFs also with their page count."""
	out = []
	for name in frappe.get_all("File", filters={"attached_to_doctype": REQUEST, "attached_to_name": request},
			order_by="creation asc", pluck="name"):
		file_doc = frappe.get_doc("File", name)
		content = file_doc.get_content()
		if isinstance(content, str):
			content = content.encode()  # Frappe decodes text files such as CSV
		info = {"file": name, "file_name": file_doc.file_name, "sha256": hashlib.sha256(content).hexdigest(),
			"is_pdf": file_doc.file_name.lower().endswith(".pdf"), "pages": 0}
		if info["is_pdf"]:
			info["pages"] = pdf_pages(content)
		out.append(info)
	return out


def pdf_pages(content: bytes) -> int:
	"""Pages in a PDF; 0 when it cannot be opened (damaged or password protected)."""
	try:
		return len(PdfReader(io.BytesIO(content)).pages)
	except (PyPdfError, DependencyError):
		return 0


def has_pdf_to_sign(request: str) -> bool:
	return any(f["pages"] for f in attached_files(request))


def signed_rows_for(doc, file: str) -> list:
	"""Approver rows that signed this file, in level order."""
	rows = []
	for row in sorted(doc.approvers, key=lambda r: r.level):
		if row.signed_on and any(f["file"] == file for f in json.loads(row.signed_files or "[]")):
			rows.append(row)
	return rows


def is_file_signed(doc, file: str) -> bool:
	return bool(signed_rows_for(doc, file))
