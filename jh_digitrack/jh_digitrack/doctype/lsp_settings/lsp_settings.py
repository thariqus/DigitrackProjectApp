# Copyright (c) 2026, Bytsolv and contributors
# For license information, please see license.txt

from frappe.model.document import Document


class LSPSettings(Document):
	"""Mid-Month Addition cut-off day and the dropdown lists of the LSP Portal."""

	def validate(self):
		self.mid_month_cutoff_day = min(max(self.mid_month_cutoff_day or 0, 0), 31)
		for field in ("qps_remarks", "display_types", "margin_support_groups"):
			self.set(field, "\n".join(options(self.get(field))))


def options(text: str | None) -> list[str]:
	"""One option per line, without blanks and repeats."""
	seen = []
	for line in (text or "").splitlines():
		line = line.strip()
		if line and line not in seen:
			seen.append(line)
	return seen
