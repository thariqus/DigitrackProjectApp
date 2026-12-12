"""LSP Sell Out: new PTT column (from the LSP PTT Cost master, like Sell In) and Revenue = Suggested Qty x PTT.
Fills PTT on rows saved before and recalculates their Revenue and % Spend; rows without a master price are
marked as manual (PTT to be typed in)."""

import frappe

from jh_digitrack.api.lsp_calculations import calc_sell_out


def execute():
	frappe.reload_doc("jh_digitrack", "doctype", "lsp_sell_out")
	rows = frappe.db.sql(
		"""select s.name, s.channel, s.article_code, s.article_name, s.uom, s.suggested_qty,
			s.original_rsp, s.discount_rsp, s.original_ptt, p.country, p.brand
		from `tabLSP Sell Out` s join `tabLocal Sales Promotion` p on p.name = s.parent""",
		as_dict=True,
	)
	for row in rows:
		specific = (row.article_code or row.article_name) and "Select All" not in (row.article_code, row.article_name)
		ptt = specific and frappe.db.get_value(
			"LSP PTT Cost",
			{"country": row.country, "brand": row.brand, "channel": row.channel, "article_code": row.article_code,
			 "article_name": row.article_name, "uom": row.uom, "ptt": [">", 0]},
			"ptt",
		)
		if ptt:
			row.original_ptt = ptt
		calc_sell_out(row)
		frappe.db.set_value(
			"LSP Sell Out",
			row.name,
			{"original_ptt": row.original_ptt or 0, "manual_price": 0 if ptt or not (row.article_code or row.article_name) else 1,
			 "sales_exp": row.sales_exp, "spend_pct": row.spend_pct},
			update_modified=False,
		)
