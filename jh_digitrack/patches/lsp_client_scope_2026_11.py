"""LSP Portal, client scope of Nov 2026: regions with their calculation logic, the row calculations move
from the Server Script into the Local Sales Promotion controller, and existing records get the new fields."""

import frappe

OLD_SERVER_SCRIPT = "Local Sales Promotion - Calculations and Checks"

# The client's spend sheets: KSA (Riyadh, Dammam, Jeddah), Bahrain, Kalyan (UAE, Oman), Abel (Qatar, Kuwait)
QPS_BY_REMARK = {"UAE", "OMAN", "QATAR", "KUWAIT"}
AP_SUPPORT = {"BAHRAIN"}
# The KSA sheet's Margin Support has no Group and Count of Customer columns
KSA = {"RIYADH", "DAMMAM", "JEDDAH"}


def execute():
	seed_regions()
	if frappe.db.exists("Server Script", OLD_SERVER_SCRIPT):
		frappe.delete_doc("Server Script", OLD_SERVER_SCRIPT, ignore_permissions=True, force=True)
	if frappe.db.has_column("Local Sales Promotion", "lsp_type"):
		frappe.db.sql(
			"update `tabLocal Sales Promotion` set lsp_type = 'Beginning of Month' where ifnull(lsp_type, '') = ''"
		)
	fill_ptt_cost_uom_and_brand()


def region_defaults(region: str) -> dict:
	return {
		"qps_logic": "Gift Qty by Remark" if region in QPS_BY_REMARK else "Gift Qty from QPS Qty",
		"margin_support_logic": "A&P Support" if region in AP_SUPPORT else "Cost less Revised Cost",
		"ms_group_columns": 0 if region in KSA else 1,
	}


def seed_regions():
	"""An LSP Region for every country used in the LSP masters and records (upper case)."""
	if not frappe.db.exists("DocType", "LSP Region"):
		return
	names = set()
	for doctype in ("LSP Customer", "LSP PTT Cost", "LSP Target", "Local Sales Promotion"):
		if frappe.db.exists("DocType", doctype) and frappe.db.has_column(doctype, "country"):
			names.update(
				(c or "").strip().upper() for c in frappe.get_all(doctype, pluck="country", distinct=True)
			)
	for region in sorted(n for n in names if n):
		if not frappe.db.exists("LSP Region", region):
			frappe.get_doc({"doctype": "LSP Region", "region_name": region, **region_defaults(region)}).insert(
				ignore_permissions=True
			)
	frappe.db.commit()


def fill_ptt_cost_uom_and_brand():
	"""Prices loaded before the UOM and Brand columns were EA prices; the brand is taken from the article name."""
	if not frappe.db.has_column("LSP PTT Cost", "uom"):
		return
	frappe.db.sql("update `tabLSP PTT Cost` set uom = 'EA' where ifnull(uom, '') = ''")
	brands = frappe.get_all("LSP Brand", pluck="name")
	rows = frappe.get_all(
		"LSP PTT Cost", filters={"brand": ["is", "not set"]}, fields=["name", "article_name"], limit_page_length=0
	)
	for row in rows:
		name = (row.article_name or "").lower()
		brand = next((b for b in brands if name.startswith(b.split()[0].lower())), None)
		if brand:
			frappe.db.set_value("LSP PTT Cost", row.name, "brand", brand, update_modified=False)
