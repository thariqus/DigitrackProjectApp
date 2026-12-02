// Copyright (c) 2026, Bytsolv and contributors
// For license information, please see license.txt

const GOAL_API = "jh_digitrack.api.goal_plan";

frappe.ui.form.on("JH Goal Plan", {
	refresh(frm) {
		if (frm.is_new()) return;
		add_approval_buttons(frm);

		if (frm.doc.docstatus === 1 && frappe.user.has_role(["System Manager", "JH Digitrack Admin"])) {
			frm.add_custom_button(__("Change Weightage"), () => revise_weightage(frm));
		}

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

// Admin only: new goal weightage for an approved plan (for example after a role change).
function revise_weightage(frm) {
	const dialog = new frappe.ui.Dialog({
		title: __("Change Weightage"),
		size: "large",
		fields: [
			{
				fieldname: "goals",
				fieldtype: "Table",
				label: __("Goals"),
				cannot_add_rows: 1,
				cannot_delete_rows: 1,
				in_place_edit: 1,
				data: frm.doc.goals.map((g) => ({ row: g.name, perspective: g.perspective, goal: g.goal, weightage: g.weightage })),
				fields: [
					{ fieldname: "row", fieldtype: "Data", hidden: 1 },
					{ fieldname: "perspective", fieldtype: "Data", label: __("Perspective"), read_only: 1, in_list_view: 1 },
					{ fieldname: "goal", fieldtype: "Data", label: __("Goal"), read_only: 1, in_list_view: 1 },
					{ fieldname: "weightage", fieldtype: "Percent", label: __("Weightage"), in_list_view: 1 },
				],
			},
			{ fieldname: "reason", fieldtype: "Small Text", label: __("Reason"), reqd: 1 },
			{
				fieldname: "note",
				fieldtype: "HTML",
				options: `<p class="text-muted small">${__(
					"Goals must total 100%. Perspective weightage follows the goals. Approved quarters keep their weightage; the next quarter starts from this one."
				)}</p>`,
			},
		],
		primary_action_label: __("Save"),
		primary_action(values) {
			const weightage = Object.fromEntries(values.goals.map((g) => [g.row, g.weightage || 0]));
			frappe
				.call({
					method: `${GOAL_API}.revise_weightage`,
					args: { name: frm.doc.name, weightage, reason: values.reason },
					freeze: true,
				})
				.then(() => {
					dialog.hide();
					frm.reload_doc();
				});
		},
	});
	dialog.show();
}
