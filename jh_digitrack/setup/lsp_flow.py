import json
import os

import frappe

FLOW_FILE = os.path.join(os.path.dirname(__file__), "flows", "jh_lsp_approval.json")
FLOW_INFO_FIELDS = {"title": "title", "category": "category", "description": "description", "icon": "icon", "color": "color"}


def sync_lsp_flow():
    """Install or update the Jaleel Stratex LSP Approval flow from flows/jh_lsp_approval.json.

    Flow Engine records cannot be plain fixtures: re-inserting a Flow Definition clears its
    published version. So the flow is kept as a Flow Engine export file, imported as a draft
    and published here, only when the file differs from the published version.
    After changing the flow in the builder, export it again over this file (builder Export, or
        bench --site <site> execute flow_engine.engine.io.export_flow --args '["jh_lsp_approval"]').
    """
    if "flow_engine" not in frappe.get_installed_apps():
        return

    from flow_engine.engine import diff, io, publish

    with open(FLOW_FILE) as f:
        data = json.load(f)
    info = data["flow"]
    code = info["code"]

    if not frappe.db.exists("Flow Definition", code):
        io.import_flow(data, code, info["title"], case_doctype=info["case_doctype"], category=info.get("category"))
    else:
        update_flow_info(code, info)
        # positions and sticky notes do not count as changes, so they do not publish a new version
        current = publish.current_version_graph(code)
        if current and not diff.graphs_differ(data["graph"], current):
            frappe.db.commit()
            return
        publish.save_draft_graph(code, data["graph"], None, force=True)

    publish.publish_flow(code, change_note="Synced from jh_digitrack on migrate")
    frappe.db.commit()


def update_flow_info(code, info):
    values = {field: info.get(key) for key, field in FLOW_INFO_FIELDS.items()}
    if values["category"] and not frappe.db.exists("Flow Category", values["category"]):
        values.pop("category")
    stored = frappe.db.get_value("Flow Definition", code, list(values), as_dict=True)
    changed = {field: value for field, value in values.items() if stored.get(field) != value}
    if changed:
        frappe.db.set_value("Flow Definition", code, changed)
