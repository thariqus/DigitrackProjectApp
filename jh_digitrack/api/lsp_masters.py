"""LSP master data uploads (``LSP Master Upload``): a sheet of the client's "LSP - Master Data & Spend
Configuration" workbook (xlsx, or csv) into LSP Customer, LSP PTT Cost, LSP Target or LSP Brand, or the
Distributor Mapping sheet into LSP Distributor.

Replace mode swaps the master's rows of every country in the file (LSP Target: every country and year
in the file) for the file's rows, in one transaction: if any row is invalid nothing changes. Existing
LSPs keep their values (they store the values, not links to the master rows)."""

import csv
import io

import frappe
from frappe import _
from frappe.utils import cint, cstr, flt, now_datetime

from jh_digitrack.patches.lsp_client_scope_2026_11 import region_defaults

REPLACE = "Replace the countries in the file"
ROLES = {"System Manager", "LSP Support"}

# Workbook columns per master: field -> accepted headers (compared without case, spaces and dots)
COLUMNS = {
	"LSP Customer": {
		"country": ("country", "region"),
		"channel": ("channel",),
		"hierarchy": ("hierarchy",),
		"customer_code": ("customer code",),
		"customer_name": ("customer name",),
	},
	"LSP PTT Cost": {
		"country": ("country", "region"),
		"channel": ("channel",),
		"brand": ("brand",),
		"article_code": ("article code",),
		"article_name": ("article name",),
		"uom": ("uom",),
		"ptt": ("ptt", "original ptt"),
		"cost": ("cost",),
	},
	"LSP Target": {
		"country": ("country", "region"),
		"brand": ("brand",),
		"month": ("month",),
		"year": ("year",),
		"budget_value": ("budget val", "budget value"),
		"budget_qty": ("budget qty",),
		"budget_eligibility": ("budget elig", "budget eligibility"),
	},
	"LSP Brand": {"brand_name": ("brand", "brand name")},
	"LSP Distributor": {
		"country": ("country", "region"),
		"brand": ("brand", "brandname", "brand name"),
		"distributor_name": ("distributor", "distributor name"),
		"email_to": ("email", "email to", "to"),
		"email_cc": ("email cc", "cc"),
	},
}
OPTIONAL = {"hierarchy", "budget_qty", "email_to", "email_cc"}
# A row repeating one of these keys is skipped (the masters refuse exact repeats)
KEYS = {
	"LSP Customer": ("country", "channel", "customer_code", "customer_name"),
	"LSP PTT Cost": ("country", "channel", "article_code", "article_name", "uom"),
	"LSP Target": ("country", "brand", "month", "year"),
	"LSP Distributor": ("country", "brand"),
}
NUMBERS = {"ptt", "cost", "budget_value", "budget_qty", "budget_eligibility"}


def _key(header) -> str:
	return " ".join(cstr(header).replace(".", " ").replace("\xa0", " ").split()).lower()


def _text(value) -> str:
	"""Cell text: 1029514.0 -> "1029514", non-breaking spaces as spaces."""
	if isinstance(value, float) and value.is_integer():
		value = int(value)
	return " ".join(cstr(value).replace("\xa0", " ").split())


def _sheets(file_doc) -> list[tuple[str, list[list]]]:
	content = file_doc.get_content()
	name = (file_doc.file_name or file_doc.file_url or "").lower()
	if name.endswith(".csv"):
		text = content.decode("utf-8-sig") if isinstance(content, bytes) else content
		return [("csv", list(csv.reader(io.StringIO(text))))]
	if not name.endswith((".xlsx", ".xlsm")):
		frappe.throw(_("Upload an .xlsx or .csv file."))
	from openpyxl import load_workbook

	# data_only: the workbook's formulas (Cost = PTT x 80%) as their saved values
	wb = load_workbook(io.BytesIO(content), read_only=True, data_only=True)
	return [(ws.title, [list(r) for r in ws.iter_rows(values_only=True)]) for ws in wb.worksheets]


def _find_table(master: str, sheets) -> tuple[str, dict, list[list]]:
	"""The first sheet whose header row (within its first 10 rows) has every column of the master."""
	columns = COLUMNS[master]
	for title, rows in sheets:
		for i, row in enumerate(rows[:10]):
			headers = {_key(h): j for j, h in enumerate(row) if _key(h)}
			index = {}
			for field, names in columns.items():
				col = next((headers[n] for n in names if n in headers), None)
				if col is not None:
					index[field] = col
			if all(f in index for f in columns if f not in OPTIONAL):
				return title, index, rows[i + 1 :]
	needed = ", ".join(names[0].title() for names in columns.values())
	frappe.throw(_("No sheet in the file has the {0} columns: {1}.").format(master, needed))


def _records(master: str, index: dict, rows: list[list]) -> list[dict]:
	# The Distributor Mapping spells some brands differently from the master ("Rkg" for "RKG")
	brands = {b.lower(): b for b in frappe.get_all("LSP Brand", pluck="name")} if master == "LSP Distributor" else {}
	out = []
	for row in rows:
		values = {}
		for field, col in index.items():
			value = row[col] if col < len(row) else None
			values[field] = flt(value) if field in NUMBERS else _text(value)
		if not any(v for k, v in values.items() if k not in NUMBERS):
			continue  # blank line
		if master == "LSP Target":
			values["year"] = cint(flt(values.get("year")))
		if master == "LSP Distributor":
			values["country"] = values["country"].upper()
			values["brand"] = brands.get(values["brand"].lower(), values["brand"])
		out.append(values)
	return out


def _check_access():
	if not set(frappe.get_roles()) & ROLES:
		frappe.throw(_("Only LSP Support can upload LSP master data."), frappe.PermissionError)


@frappe.whitelist(methods=["POST"])
def process_upload(name: str):
	"""Queue the upload (it runs in the background; the form shows the result)."""
	_check_access()
	doc = frappe.get_doc("LSP Master Upload", name)
	doc.check_permission("write")
	if doc.status == "Queued":
		frappe.throw(_("This upload is already queued."))
	doc.db_set({"status": "Queued", "log": ""})
	frappe.enqueue(run_upload, queue="long", timeout=3600, name=name, enqueue_after_commit=True)
	return {"status": "Queued"}


def run_upload(name: str):
	doc = frappe.get_doc("LSP Master Upload", name)
	try:
		result = load_master(doc)
	except Exception as e:
		frappe.db.rollback()
		message = cstr(e) if isinstance(e, frappe.ValidationError) else frappe.get_traceback()
		frappe.db.set_value("LSP Master Upload", name, {"status": "Failed", "log": message})
		frappe.db.commit()
		return
	frappe.db.set_value(
		"LSP Master Upload",
		name,
		{"status": "Completed", "rows_in_file": result["rows"], "rows_replaced": result["replaced"],
		 "rows_added": result["added"], "log": result["log"]},
	)
	frappe.db.commit()


def load_master(doc) -> dict:
	"""Validate every row, then replace / add them. Raises (nothing changed) when a row is invalid."""
	master = doc.master
	file_name = frappe.db.get_value(
		"File", {"file_url": doc.file, "attached_to_doctype": doc.doctype, "attached_to_name": doc.name}
	) or frappe.db.get_value("File", {"file_url": doc.file})
	if not file_name:
		frappe.throw(_("The uploaded file was not found. Attach it again."))
	title, index, rows = _find_table(master, _sheets(frappe.get_doc("File", file_name)))
	records, skipped = _unique(master, _records(master, index, rows))
	if not records:
		frappe.throw(_("Sheet {0} has no rows.").format(title))

	if master == "LSP Brand":
		added = 0
		for values in records:
			if values["brand_name"] and not frappe.db.exists("LSP Brand", values["brand_name"]):
				frappe.get_doc({"doctype": "LSP Brand", **values}).insert()
				added += 1
		return {"rows": len(records), "replaced": 0, "added": added, "log": f"Sheet {title}: {added} new brands."}

	if master == "LSP Customer":
		_ensure_regions({r["country"] for r in records})

	replaced = 0
	if doc.mode == REPLACE:
		replaced = _delete_scope(master, records)

	errors, added, existing = [], 0, 0
	for i, values in enumerate(records, 2):
		try:
			frappe.get_doc({"doctype": master, **values}).insert()
			added += 1
		except frappe.DuplicateEntryError as e:
			# The master's own duplicate check (not a ValidationError). Adding: the row is already there, keep it.
			frappe.clear_last_message()
			if doc.mode == REPLACE:
				errors.append(f"Row {i}: {cstr(e) or e.__class__.__name__}")
			else:
				existing += 1
		except frappe.ValidationError as e:
			frappe.clear_last_message()
			errors.append(f"Row {i}: {cstr(e) or e.__class__.__name__}")
		if len(errors) >= 50:
			break
	if errors:
		frappe.throw(
			_("Nothing was changed. Correct these rows of sheet {0} and upload again:").format(title)
			+ "\n" + "\n".join(errors)
		)
	scope = ", ".join(sorted({r["country"] for r in records}))
	return {
		"rows": len(records),
		"replaced": replaced,
		"added": added,
		"log": f"{now_datetime():%Y-%m-%d %H:%M} sheet {title}: {replaced} rows replaced, {added} rows added"
		f"{f', {existing} rows already in the master kept' if existing else ''}"
		f"{f', {skipped} repeated rows skipped' if skipped else ''} ({scope}).",
	}


def _unique(master: str, records: list[dict]) -> tuple[list[dict], int]:
	fields = KEYS.get(master)
	if not fields:
		return records, 0
	seen, out = set(), []
	for values in records:
		key = tuple(cstr(values.get(f)).lower() for f in fields)
		if key not in seen:
			seen.add(key)
			out.append(values)
	return out, len(records) - len(out)


def _ensure_regions(countries: set[str]):
	for country in sorted(c.upper() for c in countries if c):
		if not frappe.db.exists("LSP Region", country):
			frappe.get_doc({"doctype": "LSP Region", "region_name": country, **region_defaults(country)}).insert()


def _delete_scope(master: str, records: list[dict]) -> int:
	countries = {r["country"] for r in records if r.get("country")}
	filters = {"country": ["in", list(countries)]}
	if master == "LSP Target":
		filters["year"] = ["in", list({r["year"] for r in records})]
	names = frappe.get_all(master, filters=filters, pluck="name", limit_page_length=0)
	if names:
		frappe.db.delete(master, {"name": ["in", names]})
	return len(names)
