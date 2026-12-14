"""LSP Display Outlet: new % Spend per outlet (Display Amount / Projected Sales Value), filled on saved rows."""

import frappe


def execute():
	frappe.reload_doc("jh_digitrack", "doctype", "lsp_display_outlet")
	frappe.db.sql(
		"""update `tabLSP Display Outlet`
		set spend_pct = if(ifnull(sales_value, 0) != 0, round(ifnull(display_amount, 0) / sales_value * 100, 2), 0)"""
	)
