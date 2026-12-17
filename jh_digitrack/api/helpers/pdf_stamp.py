"""Signed copy of an attached PDF: each approver's signature stamped where they placed it,
plus a signature page at the end. The original file is never changed; the copy is built on
each download from the stored signatures, so it always shows everyone who has signed so far.

Positions come from the browser as fractions of the page as it is shown (top-left origin,
after rotation). Pages are normalised with transfer_rotation_to_content() first so the same
fractions land in the same place here.
"""

import io
import json

from pypdf import PdfReader, PdfWriter
from reportlab.lib.utils import ImageReader
from reportlab.pdfgen import canvas

from jh_digitrack.api.helpers.adhoc_signature import image_bytes


class SignedCopy:
	def __init__(self, original: bytes, file: str, rows: list):
		self.reader = PdfReader(io.BytesIO(original))
		self.file = file
		self.rows = rows

	def build(self, signature_page: bytes) -> bytes:
		writer = PdfWriter()
		for index, page in enumerate(self.reader.pages):
			stamps = self._stamps_for(index)
			if stamps:
				page.transfer_rotation_to_content()
				page.merge_page(self._overlay(page, stamps))
			writer.add_page(page)
		for page in PdfReader(io.BytesIO(signature_page)).pages:
			writer.add_page(page)
		out = io.BytesIO()
		writer.write(out)
		return out.getvalue()

	def _stamps_for(self, page_index: int) -> list[tuple]:
		stamps = []
		for row in self.rows:
			for p in placements_of(row):
				if p["file"] == self.file and p["page"] == page_index:
					stamps.append((row, p))
		return stamps

	def _overlay(self, page, stamps: list[tuple]):
		"""A one-page PDF the size of the page with the signature images drawn on it."""
		box = page.cropbox
		left, bottom = float(box.left), float(box.bottom)
		width, height = float(box.width), float(box.height)
		buffer = io.BytesIO()
		c = canvas.Canvas(buffer, pagesize=(float(page.mediabox.right), float(page.mediabox.top)))
		for row, p in stamps:
			x = left + p["x"] * width
			w, h = p["w"] * width, p["h"] * height
			y = bottom + height - (p["y"] * height) - h  # browser y runs down, PDF y runs up
			c.drawImage(ImageReader(io.BytesIO(image_bytes(row.signature))), x, y, w, h,
				mask="auto", preserveAspectRatio=True, anchor="c")
		c.save()
		return PdfReader(io.BytesIO(buffer.getvalue())).pages[0]


def placements_of(row) -> list[dict]:
	return json.loads(row.signature_placements or "[]")
