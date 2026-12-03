"""Calculations of a Local Sales Promotion, as in the client's "LSP - Master Data & Spend Configuration"
workbook (Nov 2026). Used by the record's controller on every save and by the portal API on drafts; the
portal (``lsp-portal/utils.ts``) uses the same formulas to show them while the user types.

Works on a ``Local Sales Promotion`` document or on a dict of its values (child rows as dicts).

Region logic (``LSP Region``):
- QPS ``Gift Qty from QPS Qty`` (KSA, Bahrain): Gift Qty = Total Qty / QPS Qty rounded down,
  Proj. Value = Total Qty x Avg. PTT, Spend = Gift Qty x Gift Value.
- QPS ``Gift Qty by Remark`` (UAE, Oman, Qatar, Kuwait): Gift Qty per Customer is entered for every remark
  (Gold Coin, Voucher, Other), Proj. Value = Total Qty x Avg. PTT (UOM "Value": Count x Avg. PTT),
  Spend = Count x Gift Qty per Customer x Gift Value.
- Margin Support ``Cost less Revised Cost`` (KSA, UAE, Oman, Qatar, Kuwait): Revised Cost = Offer PTT x
  (1 - Req. Margin), Difference = Cost - Revised Cost, Revenue = Qty x Offer PTT.
- Margin Support ``A&P Support`` (Bahrain): Total Cost = LC + A&P, Moving Cost = Offer PTT x (1 - Margin),
  Cost before A&P = Moving Cost - A&P, Difference = Moving Cost - Cost before A&P, Revenue = Qty x Original PTT.
"""

import math

import frappe
from frappe.utils import cint, date_diff, flt, getdate

TRADE_TABLES = ("sell_in", "invoice_discount", "foc", "qps", "sell_out", "margin_support")

QPS_FROM_QTY = "Gift Qty from QPS Qty"
QPS_BY_REMARK = "Gift Qty by Remark"
MS_STANDARD = "Cost less Revised Cost"
MS_AP = "A&P Support"
DEFAULT_LOGIC = {"qps_logic": QPS_FROM_QTY, "margin_support_logic": MS_STANDARD, "ms_group_columns": 1}

OTHER_REMARK = "Other"
UOM_VALUE = "Value"
SELECT_ALL = "Select All"

INCENTIVE_TYPES = ("Distributor", "Sales Team", "No. of Customer")
SALES_TEAM = "Sales Team"


# ---------------------------------------------------------------- access to documents and dicts


def _get(obj, key):
	return obj.get(key)


def _set(obj, key, value):
	if isinstance(obj, dict):
		obj[key] = value
	else:
		obj.set(key, value)


def _rows(obj, table):
	return obj.get(table) or []


def num(value) -> float:
	return flt(value)


def pct(part, whole) -> float:
	return round(flt(part) / flt(whole) * 100, 2) if flt(whole) else 0


def qty_text(value) -> str:
	"""6 -> "6", 1.5 -> "1.5" (for the FOC scheme "6+1")."""
	value = flt(value)
	return str(cint(value)) if value == cint(value) else str(value)


def region_logic(region: str | None) -> dict:
	"""QPS and Margin Support logic of a region (LSP Region), the KSA logic when not set, and whether its
	Margin Support rows have the Group and Count of Customer columns."""
	if region and frappe.db.exists("DocType", "LSP Region"):
		row = frappe.db.get_value("LSP Region", region, list(DEFAULT_LOGIC), as_dict=True)
		if row:
			logic = {k: row.get(k) or v for k, v in DEFAULT_LOGIC.items() if k != "ms_group_columns"}
			logic["ms_group_columns"] = cint(row.ms_group_columns)
			return logic
	return dict(DEFAULT_LOGIC)


# ---------------------------------------------------------------- rows


def calc_sell_in(row):
	qty, ptt = num(_get(row, "suggested_qty")), num(_get(row, "original_ptt"))
	_set(row, "difference", ptt - num(_get(row, "discount_ptt")))
	_set(row, "total_spend", qty * _get(row, "difference"))
	_set(row, "sales_exp", qty * ptt)
	_set(row, "spend_pct", pct(_get(row, "total_spend"), _get(row, "sales_exp")))


def calc_sell_out(row):
	"""The discount is on the shelf price (RSP); Revenue is at our price to the trade (PTT)."""
	qty, rsp = num(_get(row, "suggested_qty")), num(_get(row, "original_rsp"))
	_set(row, "difference", rsp - num(_get(row, "discount_rsp")))
	_set(row, "total_spend", qty * _get(row, "difference"))
	_set(row, "sales_exp", qty * num(_get(row, "original_ptt")))
	_set(row, "spend_pct", pct(_get(row, "total_spend"), _get(row, "sales_exp")))


def calc_foc(row):
	"""Scheme "6+1"; Total FOC Qty = Total Qty / (Suggested Qty x FOC Qty), as confirmed by the client.
	Net PTT = Original PTT x Total Qty / (Total Qty + Total FOC Qty): the PTT once the free units are counted."""
	qty, foc_qty, total_qty = num(_get(row, "suggested_qty")), num(_get(row, "foc_qty")), num(_get(row, "total_qty"))
	per_scheme = qty * foc_qty
	_set(row, "foc_scheme", f"{qty_text(qty)}+{qty_text(foc_qty)}" if qty or foc_qty else "")
	_set(row, "foc_units", total_qty / per_scheme if per_scheme else 0)
	all_units = total_qty + num(_get(row, "foc_units"))
	_set(row, "net_ptt", num(_get(row, "original_ptt")) * total_qty / all_units if all_units else 0)
	_set(row, "sales_exp", total_qty * num(_get(row, "original_ptt")))
	_set(row, "total_spend", _get(row, "foc_units") * num(_get(row, "cost")))
	_set(row, "spend_pct", pct(_get(row, "total_spend"), _get(row, "sales_exp")))


def calc_qps(row, logic: str):
	total_qty, avg = num(_get(row, "total_qty")), num(_get(row, "avg_value"))
	gift_value = num(_get(row, "gift_value"))
	if logic == QPS_BY_REMARK:
		# Voucher is calculated like Gold Coin: the gift quantity per customer is entered
		count = num(_get(row, "customer_count"))
		spend = count * num(_get(row, "gift_qty")) * gift_value
		revenue = count * avg if _get(row, "uom") == UOM_VALUE else total_qty * avg
	else:
		qps_qty = num(_get(row, "qps_qty"))
		# gifts cannot be fractional
		_set(row, "gift_qty", math.floor(total_qty / qps_qty) if qps_qty else 0)
		spend = num(_get(row, "gift_qty")) * gift_value
		revenue = total_qty * avg
	_set(row, "projected_value", revenue)
	_set(row, "total_spend", spend)
	_set(row, "spend_pct", pct(spend, revenue))


def calc_margin_support(row, logic: str):
	qty, cost, ap = num(_get(row, "suggested_qty")), num(_get(row, "cost")), num(_get(row, "ap_cost"))
	offer = num(_get(row, "discount_ptt"))
	moving = offer * (1 - num(_get(row, "margin_support")) / 100)
	_set(row, "revised_cost", moving)
	if logic == MS_AP:
		_set(row, "total_cost", cost + ap)
		_set(row, "cost_before_ap", moving - ap)
		_set(row, "difference", moving - _get(row, "cost_before_ap"))
		_set(row, "sales_exp", qty * num(_get(row, "original_ptt")))
	else:
		_set(row, "total_cost", cost)
		_set(row, "cost_before_ap", 0)
		_set(row, "difference", cost - moving)
		_set(row, "sales_exp", qty * offer)
	_set(row, "total_spend", qty * _get(row, "difference"))
	_set(row, "spend_pct", pct(_get(row, "total_spend"), _get(row, "sales_exp")))


def calc_invoice_discount(row):
	count, value = num(_get(row, "customer_count")), num(_get(row, "invoice_value"))
	_set(row, "sales_exp", value * count)
	_set(row, "total_spend", num(_get(row, "discount_pct")) / 100 * value * count)
	_set(row, "spend_pct", pct(_get(row, "total_spend"), _get(row, "sales_exp")))


def calc_trade_rows(obj, logic: dict):
	for row in _rows(obj, "sell_in"):
		calc_sell_in(row)
	for row in _rows(obj, "sell_out"):
		calc_sell_out(row)
	for row in _rows(obj, "foc"):
		calc_foc(row)
	for row in _rows(obj, "qps"):
		calc_qps(row, logic["qps_logic"])
	for row in _rows(obj, "margin_support"):
		calc_margin_support(row, logic["margin_support_logic"])
	for row in _rows(obj, "invoice_discount"):
		calc_invoice_discount(row)


# ---------------------------------------------------------------- display and incentive


def calc_display(obj):
	"""No. of Days and % Spend (Display Amount / Projected Sales Value) per outlet, and the Display Summary by
	channel and display type."""
	groups: dict[tuple, dict] = {}
	for row in _rows(obj, "display_outlets"):
		start, end = _get(row, "start_date"), _get(row, "tentative_date")
		_set(row, "no_of_days", date_diff(getdate(end), getdate(start)) + 1 if start and end else 0)
		_set(row, "spend_pct", pct(_get(row, "display_amount"), _get(row, "sales_value")))
		key = (_get(row, "channel") or "", _get(row, "remark") or "")
		g = groups.setdefault(
			key, {"channel": key[0], "remark": key[1], "outlet_count": 0, "display_amount": 0, "sales_projection": 0}
		)
		g["outlet_count"] += 1
		g["display_amount"] += num(_get(row, "display_amount"))
		g["sales_projection"] += num(_get(row, "sales_value"))
	summary = [{**g, "expense_pct": pct(g["display_amount"], g["sales_projection"])} for g in groups.values()]
	_set_table(obj, "display_summary", summary)


def calc_incentive(obj):
	"""Detail Incentive / % (either one fills the other), and the Incentive Summary per incentive type from the details (Remarks and Attachment of an
	existing summary row of the same type are kept)."""
	kept = {_get(r, "incentive_type"): r for r in _rows(obj, "incentive_summary") if _get(r, "incentive_type")}
	groups: dict[str, dict] = {}
	for row in _rows(obj, "incentive_details"):
		# Incentive and % are both entered: the % fills a missing Incentive, otherwise the % follows the Incentive
		sales = num(_get(row, "sales_planned"))
		if sales and not num(_get(row, "value")) and num(_get(row, "pct")):
			_set(row, "value", round(sales * num(_get(row, "pct")) / 100, 2))
		elif sales:
			_set(row, "pct", pct(_get(row, "value"), sales))
		kind = _get(row, "incentive_type") or ""
		g = groups.setdefault(kind, {"incentive_type": kind, "name_count": 0, "planned_sale": 0, "value": 0})
		# Sales Team rows carry a count of salesmen, the other types one name each
		g["name_count"] += cint(_get(row, "team_count")) if kind == SALES_TEAM else 1
		g["planned_sale"] += num(_get(row, "sales_planned"))
		g["value"] += num(_get(row, "value"))
	order = {t: i for i, t in enumerate(INCENTIVE_TYPES)}
	summary = []
	for kind, g in sorted(groups.items(), key=lambda kv: (order.get(kv[0], len(order)), kv[0])):
		old = kept.get(kind)
		summary.append(
			{
				**g,
				"pct_to_sale": pct(g["value"], g["planned_sale"]),
				"remarks": _get(old, "remarks") if old else None,
				"attachment": _get(old, "attachment") if old else None,
				**({"name": _get(old, "name")} if old is not None and _get(old, "name") else {}),
			}
		)
	_set_table(obj, "incentive_summary", summary)


def _set_table(obj, table: str, rows: list[dict]):
	if isinstance(obj, dict):
		obj[table] = rows
		return
	existing = {r.name: r for r in obj.get(table) or [] if r.name}
	obj.set(table, [])
	for row in rows:
		old = existing.get(row.get("name")) if row.get("name") else None
		if old:
			old.update(row)
			obj.append(table, old)
		else:
			obj.append(table, {k: v for k, v in row.items() if k != "name"})


# ---------------------------------------------------------------- totals


def sum_of(obj, table, field) -> float:
	return sum(num(_get(r, field)) for r in _rows(obj, table))


def spend_totals(obj) -> dict:
	trade = sum(sum_of(obj, t, "total_spend") for t in TRADE_TABLES)
	display = sum_of(obj, "display_outlets", "display_amount")
	incentive = sum_of(obj, "incentive_details", "value")
	return {"trade_spend": trade, "display_spend": display, "incentive_spend": incentive,
			"lsp_spend": trade + display + incentive}


def summary_values(inputs, lsp_spend: float) -> dict:
	"""The Summary sheet's calculated values from its inputs and the LSP spend."""
	planned = num(_get(inputs, "sales_planned"))
	# The portal lets the user type either one; the % is what is stored (typing Spends Eligibility sets it)
	spends_eligibility = round(planned * num(_get(inputs, "planned_sales_pct")) / 100, 2)
	net = spends_eligibility - sum(num(_get(inputs, k)) for k in ("rebates", "damages", "near_exp", "others"))
	total = net + num(_get(inputs, "foc_support"))
	difference = total - lsp_spend
	return {
		"spends_eligibility": spends_eligibility,
		"pct_to_budget": pct(_get(inputs, "budget_eligibility"), _get(inputs, "sales_budget")),
		"net_spend_eligibility": net,
		"total_spend_eligibility": total,
		"total_elig_pct": pct(total, planned),
		"foc_pct": pct(_get(inputs, "foc_support"), planned),
		"pct_to_planned": pct(lsp_spend, planned),
		"difference": difference,
		"act_spend_var_pct": pct(difference, planned),
	}


def calculate(obj, logic: dict | None = None):
	"""All calculated columns, tables and totals of an LSP (document or dict of values)."""
	logic = logic or region_logic(_get(obj, "country"))
	calc_trade_rows(obj, logic)
	calc_display(obj)
	calc_incentive(obj)
	totals = spend_totals(obj)
	for key, value in {**totals, **summary_values(obj, totals["lsp_spend"])}.items():
		_set(obj, key, value)
	return obj


# ---------------------------------------------------------------- checks before submit


def submit_problems(obj, logic: dict | None = None) -> list[str]:
	"""What has to be corrected before the LSP can be submitted (prices missing from the master and not
	typed in, a negative Margin Support difference, incomplete QPS / Invoice Discount / Display rows)."""
	logic = logic or region_logic(_get(obj, "country"))
	problems = []

	def article(row):
		return f"{_get(row, 'article_name') or _get(row, 'article_code')} ({_get(row, 'uom') or '-'})"

	def has_article(row):
		return bool(_get(row, "article_code") or _get(row, "article_name"))

	for i, row in enumerate(_rows(obj, "sell_in"), 1):
		if has_article(row) and num(_get(row, "original_ptt")) <= 0:
			problems.append(f"Sell In row {i}: enter the Original PTT of {article(row)}, it is not in the price master.")
	for i, row in enumerate(_rows(obj, "sell_out"), 1):
		if has_article(row) and num(_get(row, "original_ptt")) <= 0:
			problems.append(f"Sell Out row {i}: enter the PTT of {article(row)}, it is not in the price master.")
	for i, row in enumerate(_rows(obj, "foc"), 1):
		if has_article(row):
			for field, label in (("original_ptt", "Original PTT"), ("cost", "Cost")):
				if num(_get(row, field)) <= 0:
					problems.append(f"FOC row {i}: enter the {label} of {article(row)}, it is not in the price master.")
	for i, row in enumerate(_rows(obj, "margin_support"), 1):
		if not has_article(row):
			continue
		needed = [("cost", "Cost")]
		if logic["margin_support_logic"] == MS_AP:
			needed.append(("original_ptt", "Original PTT"))
		for field, label in needed:
			if num(_get(row, field)) <= 0:
				problems.append(f"Margin Support row {i}: enter the {label} of {article(row)}, it is not in the price master.")
		if num(_get(row, "difference")) < 0:
			problems.append(
				f"Margin Support row {i}: the Difference is negative ({flt(_get(row, 'difference'), 2)}). "
				"Correct the Offer PTT or the Req. Margin."
			)
	for i, row in enumerate(_rows(obj, "qps"), 1):
		if _get(row, "remark") == OTHER_REMARK and not (_get(row, "remark_other") or "").strip():
			problems.append(f"QPS row {i}: type the remark for Other.")
		if logic["qps_logic"] == QPS_BY_REMARK and num(_get(row, "customer_count")) <= 0:
			problems.append(f"QPS row {i}: enter the Count of Customer.")
	for i, row in enumerate(_rows(obj, "invoice_discount"), 1):
		if num(_get(row, "customer_count")) <= 0:
			problems.append(f"Invoice Discount row {i}: enter the Count of Customer.")
	for i, row in enumerate(_rows(obj, "display_outlets"), 1):
		if not (_get(row, "customer_code") or "").strip() or not (_get(row, "customer_name") or "").strip():
			problems.append(f"Display outlet row {i}: needs a customer code and name.")
		start, end = _get(row, "start_date"), _get(row, "tentative_date")
		if start and end and getdate(end) < getdate(start):
			problems.append(f"Display outlet row {i}: the Tentative Date is before the Start Date.")
	return problems
