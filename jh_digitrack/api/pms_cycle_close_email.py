"""J-Reflect closing email: tells each employee their final rating once HR closes the appraisal cycle.

Subject and body come from the "J-Reflect Evaluation Completed" JH Email Template.
Sent in a background job after the close commits, so a mail problem never blocks the close.
"""

import frappe
from frappe.utils import escape_html, flt, get_url

from jh_digitrack.api.helpers.email import render_email_template, send_notification_email
from jh_digitrack.api.helpers.goal_rating import rating_for_stars

TEMPLATE = "J-Reflect Evaluation Completed"
SOURCE_DOCUMENT = "J-Reflect Evaluation Completed"
HISTORY_PAGE = "/PMS/self-evaluation-history"


def queue_cycle_closed_emails(assessment_names):
	if assessment_names:
		frappe.enqueue(
			"jh_digitrack.api.pms_cycle_close_email.send_cycle_closed_emails",
			assessment_names=assessment_names,
			enqueue_after_commit=True,
		)


def send_cycle_closed_emails(assessment_names):
	for name in assessment_names:
		try:
			send_one(frappe.get_doc("Goal Assessment", name))
		except Exception:
			frappe.log_error(frappe.get_traceback(), f"J-Reflect closing email failed ({name})")


def send_one(doc):
	employee_email = frappe.db.get_value("JH User Master", {"employee_code": doc.employee_code}, "email")
	if not employee_email:
		return
	rendered = render_email_template(TEMPLATE, context(doc))
	if not rendered:
		return  # Template missing or disabled: render_email_template logged it.
	subject, message = rendered
	send_notification_email(
		source_document=SOURCE_DOCUMENT,
		recipients=employee_email,
		cc=doc.manager,
		subject=subject,
		message=message,
	)


def context(doc):
	stars = round(flt(doc.hr_rating) * 5, 1)  # Rating fields store a 0-1 fraction.
	band = rating_for_stars(stars) or {}
	return {
		"employee_name": escape_html(doc.employee_name or "Employee"),
		"year": escape_html(doc.year or ""),
		"rating": int(stars) if stars == int(stars) else stars,
		"rating_label": band.get("label", ""),
		"rating_definition": band.get("definition", ""),
		"pip": bool(doc.pip),
		"history_url": get_url(HISTORY_PAGE),
	}
