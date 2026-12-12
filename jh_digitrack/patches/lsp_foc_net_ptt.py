"""LSP FOC: fill the new Net PTT on existing rows (Original PTT x Total Qty / (Total Qty + Total FOC Qty))."""

import frappe


def execute():
	frappe.reload_doc("jh_digitrack", "doctype", "lsp_foc")
	frappe.db.sql(
		"""update `tabLSP FOC`
		set net_ptt = if(ifnull(total_qty, 0) + ifnull(foc_units, 0) > 0,
			ifnull(original_ptt, 0) * ifnull(total_qty, 0) / (ifnull(total_qty, 0) + ifnull(foc_units, 0)), 0)"""
	)
