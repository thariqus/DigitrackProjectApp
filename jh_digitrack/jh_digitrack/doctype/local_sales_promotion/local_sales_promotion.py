# Copyright (c) 2026, Bytsolv and contributors
# For license information, please see license.txt

import calendar

import frappe
from frappe import _
from frappe.model.document import Document
from frappe.utils import cint, formatdate, get_first_day, getdate, nowdate

from jh_digitrack.api.lsp_calculations import calculate

BEGINNING_OF_MONTH = "Beginning of Month"
MID_MONTH = "Mid-Month Addition"
# A Mid-Month Addition plans against its LSP's Summary, so it carries the same inputs
SUMMARY_INPUTS = (
	"sales_budget", "sales_planned", "budget_eligibility", "planned_sales_pct",
	"rebates", "damages", "near_exp", "others", "foc_support",
)


class LocalSalesPromotion(Document):
	"""An LSP for a Month / Region / Brand, run by the Flow Engine flow ``jh_lsp_approval``.

	Beginning of Month: the month's plan; one open per Month / Region / Brand, and none once one is approved.
	Mid-Month Addition: promotions added to an approved LSP up to the cut-off day (LSP Settings), approved on
	their own; the approved LSP's lines never change."""

	def before_validate(self):
		if self.lsp_month:
			self.lsp_month = get_first_day(self.lsp_month)
			self.month_label = formatdate(self.lsp_month, "MMM yyyy")
		self.lsp_type = self.lsp_type or BEGINNING_OF_MONTH
		if self.lsp_type == MID_MONTH:
			self.copy_from_parent()
		calculate(self)

	def validate(self):
		self.validate_fixed_type()
		if self.lsp_type == MID_MONTH:
			self.validate_mid_month()
		else:
			self.parent_lsp = None
			self.validate_one_open()

	def parent(self):
		if not self.parent_lsp:
			frappe.throw(_("A Mid-Month Addition needs the approved LSP it adds to."))
		return frappe.db.get_value(
			"Local Sales Promotion",
			self.parent_lsp,
			["name", "lsp_type", "lsp_status", "lsp_month", "country", "brand", *SUMMARY_INPUTS],
			as_dict=True,
		)

	def copy_from_parent(self):
		parent = self.parent()
		if not parent:
			frappe.throw(_("LSP {0} does not exist.").format(self.parent_lsp))
		for field in ("lsp_month", "country", "brand", *SUMMARY_INPUTS):
			self.set(field, parent.get(field))
		self.month_label = formatdate(self.lsp_month, "MMM yyyy")

	def validate_fixed_type(self):
		before = self.get_doc_before_save()
		if before and (before.lsp_type != self.lsp_type or (before.parent_lsp or None) != (self.parent_lsp or None)):
			frappe.throw(_("The LSP Type and the LSP it adds to cannot be changed."))

	def validate_mid_month(self):
		parent = self.parent()
		if parent.lsp_type == MID_MONTH or parent.lsp_status != "Approved":
			frappe.throw(_("Promotions can only be added to an approved Beginning of Month LSP."))
		if not self.is_new():
			return
		check_cutoff(self.lsp_month)
		open_one = frappe.db.get_value(
			"Local Sales Promotion",
			{"parent_lsp": self.parent_lsp, "flow_status": "Running", "name": ["!=", self.name or ""]},
			"name",
		)
		if open_one:
			frappe.throw(
				_("Mid-Month Addition {0} to {1} is still in progress. Submit or cancel it first.").format(
					open_one, self.parent_lsp
				)
			)

	def validate_one_open(self):
		if not (self.lsp_month and self.country and self.brand):
			return
		key = {"lsp_month": self.lsp_month, "country": self.country, "brand": self.brand,
			   "lsp_type": BEGINNING_OF_MONTH, "name": ["!=", self.name or ""]}
		label = f"{self.month_label} / {self.country} / {self.brand}"
		open_lsp = frappe.db.get_value("Local Sales Promotion", {**key, "flow_status": "Running"}, "name")
		if open_lsp:
			frappe.throw(
				_("An LSP for {0} is already in progress: {1}. Complete or cancel it first.").format(label, open_lsp)
			)
		before = self.get_doc_before_save()
		key_changed = not before or any(before.get(f) != self.get(f) for f in ("lsp_month", "country", "brand"))
		if key_changed:
			approved = frappe.db.get_value("Local Sales Promotion", {**key, "lsp_status": "Approved"}, "name")
			if approved:
				frappe.throw(
					_("The LSP for {0} is already approved: {1}. Add new promotions to it as a Mid-Month Addition.").format(
						label, approved
					)
				)


def cutoff_date(lsp_month):
	"""Last day Mid-Month Additions are allowed for an LSP month (LSP Settings), None without a cut-off."""
	day = cint(frappe.db.get_single_value("LSP Settings", "mid_month_cutoff_day"))
	if day <= 0:
		return None
	month = getdate(lsp_month)
	last = calendar.monthrange(month.year, month.month)[1]
	return month.replace(day=min(day, last))


def check_cutoff(lsp_month):
	cutoff = cutoff_date(lsp_month)
	if cutoff and getdate(nowdate()) > cutoff:
		frappe.throw(
			_("Mid-Month Additions for {0} closed on {1} (the cut-off day in LSP Settings).").format(
				formatdate(lsp_month, "MMM yyyy"), formatdate(cutoff)
			),
			title=_("Cut-off Passed"),
		)
