"""A PDF view of an attachment, so Word, Excel, PNG and JPEG files can be previewed and signed like PDFs.

PDFs are used as they are. Word and Excel files are converted with LibreOffice, and images with
Pillow. The result is kept in the site's private folder, named by the file's SHA-256, so a file is
never converted twice. A file that does not convert is tried again only after an hour, because an
open request asks for its files every few seconds. The original file is never changed: a signed Word, Excel or image file is downloaded
as a signed PDF of these pages.
"""

import hashlib
import io
import os
import shutil
import subprocess
import tempfile

import frappe
from PIL import Image, ImageOps

CONVERTED_EXTENSIONS = {"doc", "docx", "xls", "xlsx"}
IMAGE_EXTENSIONS = {"png", "jpg", "jpeg"}
SIGNABLE_EXTENSIONS = CONVERTED_EXTENSIONS | IMAGE_EXTENSIONS | {"pdf"}
A4_LONG_SIDE = 11.69  # inches
CACHE_FOLDER = "adhoc_pdf_views"
CONVERT_TIMEOUT = 90
RETRY_FAILED_AFTER = 60 * 60  # seconds


def pdf_of(file_doc) -> bytes | None:
	"""The file as PDF bytes; None when it is not a type that can be signed, or does not convert."""
	extension = file_doc.file_name.rsplit(".", 1)[-1].lower()
	if extension not in SIGNABLE_EXTENSIONS:
		return None
	content = file_bytes(file_doc)
	if extension == "pdf":
		return content
	return _cached_conversion(content, extension)


def file_bytes(file_doc) -> bytes:
	content = file_doc.get_content()
	return content.encode() if isinstance(content, str) else content  # Frappe decodes text files


def _cached_conversion(content: bytes, extension: str) -> bytes | None:
	folder = frappe.get_site_path("private", CACHE_FOLDER)
	digest = hashlib.sha256(content).hexdigest()
	path = os.path.join(folder, digest + ".pdf")
	if os.path.exists(path):
		with open(path, "rb") as f:
			return f.read()
	failed = f"digisign_conversion_failed:{digest}"
	if frappe.cache().get_value(failed, expires=True):
		return None
	pdf = _convert(content, extension)
	if not pdf:
		frappe.cache().set_value(failed, 1, expires_in_sec=RETRY_FAILED_AFTER)
	else:
		os.makedirs(folder, exist_ok=True)
		with open(path, "wb") as f:
			f.write(pdf)
	return pdf


def _convert(content: bytes, extension: str) -> bytes | None:
	return _image_to_pdf(content) if extension in IMAGE_EXTENSIONS else _office_to_pdf(content, extension)


def _image_to_pdf(content: bytes) -> bytes | None:
	"""The image as one PDF page, upright, with its long side as long as an A4 page."""
	try:
		img = ImageOps.exif_transpose(Image.open(io.BytesIO(content)))  # phone photos are often stored sideways
		page = _on_white(img)
		out = io.BytesIO()
		page.save(out, format="PDF", resolution=max(page.size) / A4_LONG_SIDE, quality=95)
		return out.getvalue()
	except (OSError, ValueError, SyntaxError, Image.DecompressionBombError):
		frappe.log_error("DigiSign: image conversion to PDF failed", frappe.get_traceback())
		return None


def _on_white(img: Image.Image) -> Image.Image:
	"""RGB pixels; transparent parts become white, as on paper."""
	if img.mode.startswith("I;16"):
		return img.point(lambda v: v / 256, "L").convert("RGB")  # a plain convert turns 16-bit grey scans white
	if not img.has_transparency_data:
		return img.convert("RGB")
	img = img.convert("RGBA")
	return Image.alpha_composite(Image.new("RGBA", img.size, "white"), img).convert("RGB")


def _office_to_pdf(content: bytes, extension: str) -> bytes | None:
	soffice = shutil.which("soffice")
	if not soffice:
		frappe.log_error("DigiSign: LibreOffice missing", "Install LibreOffice so Word and Excel files can be signed.")
		return None
	with tempfile.TemporaryDirectory() as work:
		source = os.path.join(work, f"document.{extension}")
		with open(source, "wb") as f:
			f.write(content)
		# Each run gets its own profile: LibreOffice refuses to start while another run holds one.
		command = [soffice, f"-env:UserInstallation=file://{work}/profile", "--headless", "--norestore",
			"--convert-to", "pdf", "--outdir", work, source]
		try:
			subprocess.run(command, capture_output=True, timeout=CONVERT_TIMEOUT, check=True)
			with open(os.path.join(work, "document.pdf"), "rb") as f:
				return f.read()
		except (subprocess.SubprocessError, OSError):
			frappe.log_error("DigiSign: conversion to PDF failed", frappe.get_traceback())
			return None
