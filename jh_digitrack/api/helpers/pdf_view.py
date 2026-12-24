"""A PDF view of an attachment, so Word and Excel files can be previewed and signed like PDFs.

PDFs are used as they are. Word and Excel files are converted with LibreOffice once and the
result is kept in the site's private folder, named by the file's SHA-256, so a file is never
converted twice. The original file is never changed: a signed Word or Excel file is downloaded
as a signed PDF of these pages.
"""

import hashlib
import os
import shutil
import subprocess
import tempfile

import frappe

CONVERTED_EXTENSIONS = {"doc", "docx", "xls", "xlsx"}
SIGNABLE_EXTENSIONS = CONVERTED_EXTENSIONS | {"pdf"}
CACHE_FOLDER = "adhoc_pdf_views"
CONVERT_TIMEOUT = 90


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
	path = os.path.join(folder, hashlib.sha256(content).hexdigest() + ".pdf")
	if os.path.exists(path):
		with open(path, "rb") as f:
			return f.read()
	pdf = _convert(content, extension)
	if pdf:
		os.makedirs(folder, exist_ok=True)
		with open(path, "wb") as f:
			f.write(pdf)
	return pdf


def _convert(content: bytes, extension: str) -> bytes | None:
	soffice = shutil.which("soffice")
	if not soffice:
		frappe.log_error("Dynamic Workflow: LibreOffice missing", "Install LibreOffice so Word and Excel files can be signed.")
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
			frappe.log_error("Dynamic Workflow: conversion to PDF failed", frappe.get_traceback())
			return None
