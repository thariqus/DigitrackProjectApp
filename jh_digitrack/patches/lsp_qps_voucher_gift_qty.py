"""LSP QPS: Voucher is now calculated like Gold Coin (Spend = Count x Gift Qty x Gift Value, Gift Qty entered).
Voucher rows saved before had Gift Qty = Count and Spend = Count x Gift Value; Gift Qty 1 keeps that Spend."""

import frappe


def execute():
	if not frappe.db.has_column("LSP QPS", "remark"):
		return
	frappe.db.sql(
		"""update `tabLSP QPS` q
		join `tabLocal Sales Promotion` p on p.name = q.parent
		join `tabLSP Region` r on r.name = p.country
		set q.gift_qty = 1
		where q.remark = 'Voucher' and r.qps_logic = 'Gift Qty by Remark'"""
	)
