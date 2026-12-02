// Copyright (c) 2026, Bytsolv and contributors
// For license information, please see license.txt

frappe.ui.form.on("JH Goal Quarterly Review", {
	setup(frm) {
		// Only approved yearly plans can be reviewed.
		frm.set_query("goal_plan", () => ({ filters: { docstatus: 1 } }));
	},

	refresh(frm) {
		// Goals are fixed by the yearly plan: no adding or removing rows here.
		frm.set_df_property("items", "cannot_add_rows", true);
		frm.set_df_property("items", "cannot_delete_rows", true);
		if (frm.is_new() || frm.doc.docstatus !== 0) return;

		const run = (method, args = {}) =>
			frappe
				.call({
					method: `jh_digitrack.api.goal_plan.${method}`,
					args: { doctype: frm.doctype, name: frm.doc.name, ...args },
					freeze: true,
				})
				.then(() => frm.reload_doc());

		if (["Draft", "Rejected"].includes(frm.doc.status)) {
			frm.add_custom_button(__("Send for Approval"), () => {
				if (frm.is_dirty()) return frappe.msgprint(__("Save your changes first."));
				run("send_for_approval");
			});
		}

		if (frm.doc.status === "Pending Approval") {
			frm.add_custom_button(__("Approve"), () => approve(frm, run), __("Approval"));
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
	},
});

// Text goals are rated by the manager while approving.
function approve(frm, run) {
	const text_goals = frm.doc.items.filter((item) => item.uom === "Text");
	if (!text_goals.length) return run("approve");
	frappe.prompt(
		text_goals.map((item) => ({ fieldname: item.name, fieldtype: "Percent", label: item.goal, reqd: 1 })),
		(values) => run("approve", { text_ratings: values }),
		__("Rate the Text goals (0 to 100%)")
	);
}
