import frappe
from frappe import _


def get_allowed_sales_org_names(user=None):
    user = user or frappe.session.user
    if not frappe.db.exists("User Sales Org Mapping", user):
        return []

    doc = frappe.get_doc("User Sales Org Mapping", user)
    return [row.sales_organization for row in doc.sales_organizations if row.allowed]


@frappe.whitelist()
def get_user_sales_organizations():
    names = get_allowed_sales_org_names()
    if not names:
        return []

    return frappe.get_all(
        "Sales Organization",
        filters={"name": ["in", names]},
        fields=["name"],
        order_by="name asc",
    )