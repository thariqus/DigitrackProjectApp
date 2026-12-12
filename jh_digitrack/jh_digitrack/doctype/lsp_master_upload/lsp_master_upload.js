// Copyright (c) 2026, Bytsolv and contributors
// For license information, please see license.txt

frappe.ui.form.on("LSP Master Upload", {
	refresh(frm) {
		if (frm.is_new() || !frm.doc.file || frm.doc.status === "Queued") {
			if (frm.doc.status === "Queued") {
				frm.dashboard.set_headline(__("Processing in the background. Reload to see the result."));
			}
			return;
		}
		const label = frm.doc.status === "Draft" ? __("Process") : __("Process Again");
		frm.add_custom_button(label, () => {
			const replace = frm.doc.mode === "Replace the countries in the file";
			const message = replace
				? __("Replace the {0} rows of every country in the file with the file's rows?", [frm.doc.master])
				: __("Add the file's rows to {0}?", [frm.doc.master]);
			frappe.confirm(message, () =>
				frappe
					.call({
						method: "jh_digitrack.api.lsp_masters.process_upload",
						args: { name: frm.doc.name },
						freeze: true,
					})
					.then(() => frm.reload_doc())
			);
		}).addClass("btn-primary");
	},
});
