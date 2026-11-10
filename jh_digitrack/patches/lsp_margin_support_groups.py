"""LSP Margin Support, per the client's spend sheets: the Group dropdown starts with "ALL A AND B CLASS", and
the KSA regions (whose sheet has no Group and Count of Customer columns) hide those two columns."""

import frappe

from jh_digitrack.patches.lsp_client_scope_2026_11 import KSA

DEFAULT_GROUPS = "ALL A AND B CLASS"


def execute():
	if frappe.db.exists("DocType", "LSP Settings"):
		frappe.reload_doc("jh_digitrack", "doctype", "lsp_settings")
		if not frappe.db.get_single_value("LSP Settings", "margin_support_groups"):
			frappe.db.set_single_value("LSP Settings", "margin_support_groups", DEFAULT_GROUPS)
	if frappe.db.exists("DocType", "LSP Region"):
		frappe.reload_doc("jh_digitrack", "doctype", "lsp_region")
		for region in frappe.get_all("LSP Region", pluck="name"):
			frappe.db.set_value("LSP Region", region, "ms_group_columns", 0 if region in KSA else 1, update_modified=False)
