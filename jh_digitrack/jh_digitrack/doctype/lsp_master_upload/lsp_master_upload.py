# Copyright (c) 2026, Bytsolv and contributors
# For license information, please see license.txt

import frappe
from frappe import _
from frappe.model.document import Document


class LSPMasterUpload(Document):
	"""A sheet of the LSP Master Data workbook to load into an LSP master (processed by
	``jh_digitrack.api.lsp_masters``)."""

	def validate(self):
		if self.file and not self.file.lower().endswith((".xlsx", ".xlsm", ".csv")):
			frappe.throw(_("Upload an .xlsx or .csv file."))
		if self.master == "LSP Brand":
			self.mode = "Add new rows only"
		before = self.get_doc_before_save()
		if before and self.status == before.status and (before.file != self.file or before.master != self.master):
			self.status = "Draft"
