"""Signed copy of an attached PDF: each approver's signature stamped where they placed it, with
their name, employee ID and time below it, and their comments under their name; plus a signature page at the end. The original file is never changed; the copy is built on
each download from the stored signatures, so it always shows everyone who has signed so far.

Positions come from the browser as fractions of the page as it is shown (top-left origin,
after rotation). Pages are normalised with transfer_rotation_to_content() first so the same
fractions land in the same place here.
"""

import io
import json
import os

from pypdf import PdfReader, PdfWriter
from reportlab.lib.utils import ImageReader, simpleSplit
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen import canvas

from jh_digitrack.api.helpers.adhoc_signature import image_bytes


# Text sizes as a share of the page's shorter side; PageStamps.tsx uses the same ones.
CAPTION_SIZE = 0.012
COMMENT_SIZE = 0.015
LINE = 1.25
UNICODE_FONT = "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"


class SignedCopy:
	def __init__(self, original: bytes, file: str, rows: list, captions: dict):
		"""captions: approver row name -> the lines to print under that approver's signature."""
		self.captions = captions
		self.font = _font()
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
		"""What to draw on this page: (draw function, approver row, box)."""
		def on_page(boxes):
			return [b for b in boxes if b["file"] == self.file and b["page"] == page_index]

		stamps = []
		for row in self.rows:
			stamps += [(self._draw_signature, row, p) for p in on_page(_boxes(row.signature_placements))]
			stamps += [(self._draw_comment, row, c) for c in on_page(_boxes(row.signature_comments))]
		return stamps

	def _overlay(self, page, stamps: list[tuple]):
		"""A one-page PDF the size of the page with the signatures and comments drawn on it."""
		buffer = io.BytesIO()
		c = canvas.Canvas(buffer, pagesize=(float(page.mediabox.right), float(page.mediabox.top)))
		c.translate(float(page.cropbox.left), float(page.cropbox.bottom))
		size = float(page.cropbox.width), float(page.cropbox.height)
		for draw, row, box in stamps:
			draw(c, size, row, box)
		c.save()
		return PdfReader(io.BytesIO(buffer.getvalue())).pages[0]

	def _draw_signature(self, c, size, row, p):
		width, height = size
		font_size = min(size) * CAPTION_SIZE
		lines = self.captions[row.name]
		w, h = p["w"] * width, p["h"] * height
		# Browser y runs down, PDF y runs up. Keep room for the caption at the page end.
		y = max(height - p["y"] * height - h, font_size * LINE * (len(lines) + 0.5))
		x = p["x"] * width
		c.drawImage(ImageReader(io.BytesIO(image_bytes(row.signature))), x, y, w, h,
			mask="auto", preserveAspectRatio=True, anchor="c")
		c.setFont(self.font, font_size)
		c.setFillGray(0.25)
		longest = max(pdfmetrics.stringWidth(line, self.font, font_size) for line in lines)
		center = min(max(x + w / 2, longest / 2), width - longest / 2)
		for i, line in enumerate(lines, start=1):
			c.drawCentredString(center, y - i * font_size * LINE, line)

	def _draw_comment(self, c, size, row, note):
		width, height = size
		font_size = min(size) * COMMENT_SIZE
		pad, step = font_size * 0.5, font_size * LINE
		w = note["w"] * width
		author = simpleSplit(self.captions[row.name][0], self.font, font_size, w - 2 * pad)
		lines = author + simpleSplit(note["text"], self.font, font_size, w - 2 * pad)
		box_height = len(lines) * step + 2 * pad
		x, y = note["x"] * width, max(height - note["y"] * height - box_height, 0)
		c.setFillColorRGB(1, 0.98, 0.88)
		c.setStrokeColorRGB(0.85, 0.7, 0.4)
		c.setLineWidth(0.5)
		c.rect(x, y, w, box_height, fill=1)
		c.setFont(self.font, font_size)
		for i, line in enumerate(lines):
			if i < len(author):
				c.setFillColorRGB(0.59, 0.18, 0.15)
			else:
				c.setFillGray(0.1)
			c.drawString(x + pad, y + box_height - pad - font_size - i * step, line)


def _boxes(value: str | None) -> list[dict]:
	return json.loads(value or "[]")


def _font() -> str:
	"""A font that covers accented and non-Latin names when the server has it, else Helvetica."""
	if not os.path.exists(UNICODE_FONT):
		return "Helvetica"
	if "DejaVuSans" not in pdfmetrics.getRegisteredFontNames():
		pdfmetrics.registerFont(TTFont("DejaVuSans", UNICODE_FONT))
	return "DejaVuSans"
