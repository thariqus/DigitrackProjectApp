"""LSP Incentive Detail: Sales Team rows keep a count of salesmen (team_count) instead of names. Rows saved
before named one salesman each, so they get Count 1 and the Incentive Summary counts stay the same."""

import frappe


def execute():
	frappe.reload_doc("jh_digitrack", "doctype", "lsp_incentive_detail")
	frappe.db.sql(
		"""update `tabLSP Incentive Detail` set team_count = 1
		where incentive_type = 'Sales Team' and ifnull(team_count, 0) = 0"""
	)
