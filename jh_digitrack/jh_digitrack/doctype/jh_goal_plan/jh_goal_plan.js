// Copyright (c) 2026, Bytsolv and contributors
// For license information, please see license.txt

const GOAL_API = "jh_digitrack.api.goal_plan";

frappe.ui.form.on("JH Goal Plan", {
	refresh(frm) {
		if (frm.is_new()) return;
		add_approval_buttons(frm);

		if (frm.doc.docstatus === 1) {
			frm.add_custom_button(__("Create Quarterly Review"), () => {
				frappe.prompt(
					{ fieldname: "quarter", fieldtype: "Select", label: __("Quarter"), options: "Q1\nQ2\nQ3\nQ4", reqd: 1 },
					(values) =>
						frappe
							.call({
								method: `${GOAL_API}.create_quarterly_review`,
								args: { goal_plan: frm.doc.name, quarter: values.quarter },
								freeze: true,
							})
							.then((r) => frappe.set_route("Form", "JH Goal Quarterly Review", r.message)),
					__("Create Quarterly Review")
				);
			});
		}
	},
});

function add_approval_buttons(frm) {
	const run = (method, args = {}) =>
		frappe
			.call({ method: `${GOAL_API}.${method}`, args: { doctype: frm.doctype, name: frm.doc.name, ...args }, freeze: true })
			.then(() => frm.reload_doc());

	if (frm.doc.docstatus !== 0) return;

	if (["Draft", "Rejected"].includes(frm.doc.status)) {
		frm.add_custom_button(__("Send for Approval"), () => {
			if (frm.is_dirty()) return frappe.msgprint(__("Save your changes first."));
			run("send_for_approval");
		});
	}

	if (frm.doc.status === "Pending Approval") {
		frm.add_custom_button(__("Approve"), () => run("approve"), __("Approval"));
		frm.add_custom_button(
			__("Reject"),
			() =>
				frappe.prompt(
					{ fieldname: "comment", fieldtype: "Small Text", label: __("Reason"), reqd: 1 },
					(values) => run("return_for_changes", { comment: values.comment }),
					__("Reject")
				),
			__("Approval")
		);
	}
}
