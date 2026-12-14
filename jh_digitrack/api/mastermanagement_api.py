import os
import json
import re
from datetime import datetime

import frappe
import requests
from dotenv import load_dotenv

# api/ -> jh_digitrack/ (inner package) -> jh_digitrack/ (app root)
ENV_PATH = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", ".env"))
load_dotenv(ENV_PATH)

SAP_USERNAME = os.getenv("SAP_USERNAME")
SAP_PASSWORD = os.getenv("SAP_PASSWORD")

SAP_CUSTOMER_URL = os.getenv("SAP_CUSTOMER_CREATE_URL")
SAP_CUSTOMER_ACTIVATION_URL = os.getenv("SAP_CUSTOMER_ACTIVATION_URL")
SAP_CUSTOMER_SEARCH_URL = os.getenv("SAP_CUSTOMER_SEARCH_URL")

def _sap_auth():
    """Return SAP credentials, or fail with a clear message instead of sending empty ones."""
    if not SAP_USERNAME or not SAP_PASSWORD:
        raise RuntimeError(f"SAP credentials not loaded. Expected them in {ENV_PATH}")
    return (SAP_USERNAME, SAP_PASSWORD)


def to_int_or_none(value):
    value = str(value or "").strip()
    return int(value) if value.isdigit() else None


def _get_sap_status(sap_response):
    if not isinstance(sap_response, dict):
        return None

    data = sap_response.get("data")
    if isinstance(data, list):
        data = data[0] if data else None

    if isinstance(data, dict):
        return data.get("status")

    return None

def _get_sap_message(sap_response):
    body = _get_sap_body(sap_response) or {}
    return (
        body.get("message")
        or (body.get("error_details") or {}).get("error_message")
        or ""
    )

def _get_sap_body(sap_response):
    """Returns the SAP body (the dict holding status, code, message) or None."""
    if not isinstance(sap_response, dict):
        return None

    data = sap_response.get("data")
    if isinstance(data, list):
        data = data[0] if data else None

    return data if isinstance(data, dict) else None


def _get_sap_customer_code(sap_response):
    """
    Returns the SAP customer code (e.g. '0001075719').
    Checks custom_customer_code on the body, then on the nested record,
    then parses "Customer Code: XXXX" from the message.
    """
    body = _get_sap_body(sap_response)
    if not body:
        return ""

    code = str(body.get("custom_customer_code") or "").strip()

    if not code:
        nested = body.get("data")
        if isinstance(nested, list):
            nested = nested[0] if nested else {}
        if isinstance(nested, dict):
            code = str(nested.get("custom_customer_code") or "").strip()

    if code:
        return code

    match = re.search(r"Customer Code:\s*(\w+)", str(body.get("message") or ""))
    return match.group(1) if match else ""


# ---------------------------------------------------------------------------
# Master Management API
# Provides fetch endpoints for:
# 1. Transportation Zone Codes
# 2. Sales District Codes
# 3. Customer Groups
# ----------------------------------------------------------------------

# =========================================================
# SAP CUSTOMER CREATE
# =========================================================





def create_sap_customer(data):
    """
    Send customer details to SAP.
    """

    payload = {
        "type": "Y",
        "customerName": data.get("customer_name"),
        "businessName": data.get("business_name"),
        "trNumber": data.get("tr_number"),
        "customerType": data.get("customer_type"),
        "IDType": data.get("id_type"),
        "IDNumber": data.get("id_number"),
        "tradeLicense": data.get("custom_trade_license_no"),
        "tradeLicenseDate": _format_sap_date(data.get("trade_license_expiry")),

        "address": {
            "street": data.get("custom_street"),
            "area": data.get("custom_area"),
            "emirate": data.get("custom_region"),
            "city": data.get("custom_city"),
            "poBox": data.get("po_box")
        },

        "contact": {
            "email": data.get("email_id"),
            "mobileNo": data.get("mobile_no"),
        },

         "salesArea":{
            "SalesOrg": data.get("sales_organization"),
            "Div": data.get("division"),
            "DisChannel": data.get("distribution_channel"),
        },

        "sales": {
            "customerGroup": data.get("customer_group"),
            "salesDistrict": data.get("sales_district"),
            "transportationZone": data.get("transportation_zone")
        }
    }
    print("the payload *****:", payload)

    try:
        response = requests.post(
            SAP_CUSTOMER_URL,
            json=payload,
            headers={
                "Content-Type": "application/json",
                "Accept": "application/json"
            },
            auth=_sap_auth(),
            timeout=30
        )

        try:
            sap_data = response.json()
        except ValueError:
            sap_data = {
                "raw_response": response.text
            }

        return {
            "success": response.ok,
            "status_code": response.status_code,
            "data": sap_data
        }

    except requests.exceptions.RequestException as e:
        frappe.log_error(
            frappe.get_traceback(),
            "SAP Customer Create API Error"
        )

        return {
            "success": False,
            "status_code": 500,
            "data": {
                "error": str(e)
            }
        }


def _format_sap_date(value):
    if not value:
        return ""
    try:
        return datetime.strptime(value, "%Y-%m-%d").strftime("%d.%m.%Y")
    except ValueError:
        return value


@frappe.whitelist(methods=["POST"])
def create_sap_customer_confirm(data):
    """
    Send customer details to SAP.
    """

    # Resolve the Customer Group record ID to its readable name, as create_customer does
    group_id = (data.get("customer_group") or "").strip()
    data["customer_group"] = (
        frappe.db.get_value("Customer Group", group_id, "customer_group_name")
        or group_id
    )

    payload = {
        "type": "X",
        "customerName": data.get("customer_name"),
        "businessName": data.get("business_name"),
        "trNumber": data.get("tr_number"),
        "customerType": data.get("customer_type"),
        "IDType": data.get("id_type"),
        "IDNumber": data.get("id_number"),
        "tradeLicense": data.get("custom_trade_license_no"),
        "tradeLicenseDate": _format_sap_date(data.get("trade_license_expiry")),

        "address": {
            "street": data.get("custom_street"),
            "area": data.get("custom_area"),
            "emirate": data.get("custom_region"),
            "city": data.get("custom_city"),
            "poBox": data.get("po_box")
        },

        "contact": {
            "email": data.get("email_id"),
            "mobileNo": data.get("mobile_no"),
        },

        "salesArea":{
            "SalesOrg": data.get("sales_organization"),
            "Div": data.get("division"),
            "DisChannel": data.get("distribution_channel"),
        },

        "sales": {
            "customerGroup": data.get("customer_group"),
            "salesDistrict": data.get("sales_district"),
            "transportationZone": data.get("transportation_zone")
        }
    }
    print("the payload *****:", payload)

    try:
        response = requests.post(
            SAP_CUSTOMER_URL,
            json=payload,
            headers={
                "Content-Type": "application/json",
                "Accept": "application/json"
            },
            auth=_sap_auth(),
            timeout=30
        )

        try:
            sap_data = response.json()
            print("SAP CONFIRM HTTP:", response.status_code)
            print("SAP RESPONSE:", sap_data)
        except ValueError:
            sap_data = {
                "raw_response": response.text
            }

        return {
            "success": response.ok,
            "status_code": response.status_code,
            "data": sap_data
        }

    except requests.exceptions.RequestException as e:
        frappe.log_error(
            frappe.get_traceback(),
            "SAP Customer Create API Error"
        )

        return {
            "success": False,
            "status_code": 500,
            "data": {
                "error": str(e)
            }
        }


# =========================================================
# SAP CUSTOMER ACTIVATION
# =========================================================



def send_customer_activation_to_sap(
    customer_code,
    sales_organization=None,
    distribution_channel=None,
    division=None,
):
    """
    Send customer activation data to SAP.

    SAP response does NOT control whether the Frappe
    Activate Customer API succeeds.
    """

    payload = {
        "customercode": customer_code,
        "salesArea": {
            "SalesOrg": sales_organization,
            "Div": division,
            "DisChannel": distribution_channel,
        },
    }

    try:
        print("SAP ACTIVATION PAYLOAD:", payload)

        response = requests.post(
            SAP_CUSTOMER_ACTIVATION_URL,
            json=payload,
            headers={
                "Content-Type": "application/json",
                "Accept": "application/json"
            },
            auth=_sap_auth(),
            timeout=30,
        )

        print("SAP ACTIVATION STATUS:", response.status_code)

        try:
            sap_data = response.json()
            print("SAP ACTIVATION RESPONSE:", sap_data)
        except ValueError:
            sap_data = {"raw_response": response.text}

        return {
            "success": response.ok,
            "status_code": response.status_code,
            "data": sap_data,
        }

    except Exception as e:
        frappe.log_error(
            title="SAP Customer Activation Error",
            message=frappe.get_traceback(),
        )

        return {
            "success": False,
            "status_code": 500,
            "data": {"error": str(e)},
        }


# =========================================================
# SAP CUSTOMER SEARCH
# =========================================================

@frappe.whitelist()
def search_sap_customer(
    customerName=None,
    customercode=None,
    trNumber=None,
    tradeLicense=None,
    address=None,
    contact=None,
):
    """
    Search customer details from SAP.

    Any one field can be used for searching.
    Multiple fields can also be provided.
    """

    
    print("url:", SAP_CUSTOMER_SEARCH_URL)

    # Clean input
    customerName = (customerName or "").strip()
    customercode = (customercode or "").strip()
    trNumber = (trNumber or "").strip()
    tradeLicense = (tradeLicense or "").strip()

    # Extract nested address / contact sent by the frontend
    address = frappe.parse_json(address) or {}
    contact = frappe.parse_json(contact) or {}

    street = (address.get("street") or "").strip()
    area = (address.get("area") or "").strip()
    emirate = (address.get("emirate") or "").strip()
    city = (address.get("city") or "").strip()

    mobileNo = (contact.get("mobileNo") or "").strip()

    # At least one field is required
    if not any([
        customerName,
        customercode,
        trNumber,
        tradeLicense,
        street,
        area,
        emirate,
        city,
        mobileNo,
    ]):
        frappe.throw(
            "Please enter at least one customer detail."
        )

    # Send all fields to SAP.
    # Empty fields are ignored by SAP if its API is designed
    # to treat empty values as no filter.

    payload = {
        "customerName": customerName,
        "customercode": to_int_or_none(customercode),
        "trNumber": to_int_or_none(trNumber),
        "tradeLicense": tradeLicense,
        "address": {
            "street": street,
            "area": area,
            "emirate": emirate,
            "city": city,
        },
        "contact": {
            "mobileNo": mobileNo
        }
    }

    print("======================================")
    print("SAP CUSTOMER SEARCH")
    print("PAYLOAD:", payload)
    print("======================================")

    try:

        response = requests.post(
            SAP_CUSTOMER_SEARCH_URL,
            json=payload,
            headers={
                "Content-Type": "application/json",
                "Accept": "application/json",
            },
            auth=_sap_auth(),
            timeout=30,
        )

        print("SAP STATUS:", response.status_code)
        print("SAP RESPONSE:", response.text)

        # Try to decode SAP response
        try:
            sap_response = response.json()
        except ValueError:
            sap_response = {
                "status": "FAILED",
                "errorCode": str(response.status_code),
                "message": response.text
            }

        # ---------------------------------------------------------
        # SAP SUCCESS
        # ---------------------------------------------------------

        if response.ok:

            return {
                "success": True,
                "status_code": response.status_code,
                "data": sap_response
            }

        # ---------------------------------------------------------
        # SAP FAILURE
        # ---------------------------------------------------------

        return {
            "success": False,
            "status_code": response.status_code,
            "data": sap_response
        }

    except requests.exceptions.Timeout:

        frappe.log_error(
            frappe.get_traceback(),
            "SAP Customer Search Timeout"
        )

        return {
            "success": False,
            "status_code": 408,
            "data": {
                "status": "FAILED",
                "errorCode": "408",
                "message": "SAP customer search request timed out."
            }
        }

    except requests.exceptions.ConnectionError:

        frappe.log_error(
            frappe.get_traceback(),
            "SAP Customer Search Connection Error"
        )

        return {
            "success": False,
            "status_code": 503,
            "data": {
                "status": "FAILED",
                "errorCode": "503",
                "message": "Unable to connect to SAP customer service."
            }
        }

    except requests.exceptions.RequestException as e:

        frappe.log_error(
            frappe.get_traceback(),
            "SAP Customer Search Error"
        )

        return {
            "success": False,
            "status_code": 500,
            "data": {
                "status": "FAILED",
                "errorCode": "500",
                "message": str(e)
            }
        }

    except Exception as e:

        frappe.log_error(
            frappe.get_traceback(),
            "SAP Customer Search Unexpected Error"
        )

        return {
            "success": False,
            "status_code": 500,
            "data": {
                "status": "FAILED",
                "errorCode": "500",
                "message": str(e)
            }
        }


# =========================================================
# ACTIVATE CUSTOMER
# =========================================================

@frappe.whitelist(methods=["POST"])
def activate_customer(
    customer_code=None,
    sales_organization=None,
    distribution_channel=None,
    division=None,
):
    try:

        # =====================================================
        # CLEAN INPUT
        # =====================================================

        customer_code = (customer_code or "").strip()
        sales_organization = (sales_organization or "").strip()
        distribution_channel = (distribution_channel or "").strip()
        division = (division or "").strip()

        # =====================================================
        # VALIDATION
        # =====================================================

        if not customer_code:
            frappe.local.response["http_status_code"] = 400
            return {
                "status_code": 400,
                "message": "Customer Code is required.",
            }

        missing = [
            label
            for label, value in [
                ("Sales Organization", sales_organization),
                ("Distribution Channel", distribution_channel),
                ("Division", division),
            ]
            if not value
        ]

        if missing:
            frappe.local.response["http_status_code"] = 400
            return {
                "status_code": 400,
                "message": f"{', '.join(missing)} {'is' if len(missing) == 1 else 'are'} required.",
            }
        denied = _sales_org_denied(sales_organization)
        if denied:
            return denied

        # =====================================================
        # SAVE TO ACTIVATE CUSTOMER DOCTYPE
        # =====================================================

        doc = frappe.get_doc({
            "doctype": "Activate Customer",
            "customer_code": customer_code,
            "sales_organization": sales_organization,
            "distribution_channel": distribution_channel,
            "division": division,
        })

        doc.insert(ignore_permissions=True)
        frappe.db.commit()

        print("ACTIVATE CUSTOMER SAVED:", doc.name)

        # =====================================================
        # SEND TO SAP
        # =====================================================

        sap_response = send_customer_activation_to_sap(
            customer_code,
            sales_organization,
            distribution_channel,
            division,
        )

        doc.db_set(
            {
                "status": (_get_sap_status(sap_response) or "").strip().upper(),
                "sap_message": _get_sap_message(sap_response),
                "sap_response": json.dumps(sap_response, indent=2, ensure_ascii=False),
            },
            update_modified=True,
        )
        frappe.db.commit()

        # =====================================================
        # RETURN SUCCESS
        # =====================================================

        return {
            "status_code": 200,
            "message": "Customer activation submitted successfully.",
            "data": {
                "name": doc.name,
                "customer_code": customer_code,
                "sales_organization": sales_organization,
                "distribution_channel": distribution_channel,
                "division": division,
            },
            "sap_response": sap_response,
        }

    except Exception:
        print("ACTIVATE CUSTOMER ERROR:\n", frappe.get_traceback())

        frappe.log_error(
            title="Activate Customer Error",
            message=frappe.get_traceback(),
        )

        frappe.local.response["http_status_code"] = 500

        return {
            "status_code": 500,
            "message": "Unable to save customer activation.",
        }


@frappe.whitelist(methods=["GET"])
def get_transportation_zones(search=None):
    """
    Fetch all Transportation Zone Code master records.

    Optional Parameters
    -------------------
    search : str – Filter by code or title (partial match, case-insensitive)

    Returns
    -------
    {
        "status_code": 200,
        "message": "success",
        "count": <int>,
        "data": [
            {
                "name": "...",
                "transportation_zone_code": "...",
                "transportation_zone_title": "..."
            },
            ...
        ]
    }
    """
    try:
        or_filters = {}

        if search:
            or_filters = {
                "transportation_zone_code": ["like", f"%{search}%"],
                "transportation_zone_title": ["like", f"%{search}%"],
            }

        data = frappe.db.get_all(
            "Transportation Zone Code",
            or_filters=or_filters,
            fields=["name", "transportation_zone_code", "transportation_zone_title"],
            order_by="transportation_zone_code asc",
        )

        return {
            "status_code": 200,
            "message": "success",
            "count": len(data),
            "data": data,
        }

    except Exception:
        frappe.log_error(frappe.get_traceback(), "Get Transportation Zones Error")
        frappe.local.response["http_status_code"] = 500
        return {
            "status_code": 500,
            "message": "Internal Server Error. Please contact Administrator.",
            "count": 0,
            "data": [],
        }


# ---------------------------------------------------------------------------

@frappe.whitelist(methods=["GET"])
def get_sales_districts(search=None):
    """
    Fetch all Sales District Code master records.

    Optional Parameters
    -------------------
    search : str – Filter by code or title (partial match, case-insensitive)

    Returns
    -------
    {
        "status_code": 200,
        "message": "success",
        "count": <int>,
        "data": [
            {
                "name": "...",
                "sales_district_code": "...",
                "sales_district_title": "..."
            },
            ...
        ]
    }
    """
    try:
        or_filters = {}

        if search:
            or_filters = {
                "sales_district_code": ["like", f"%{search}%"],
                "sales_district_title": ["like", f"%{search}%"],
            }

        data = frappe.db.get_all(
            "Sales District Code",
            or_filters=or_filters,
            fields=["name", "sales_district_code", "sales_district_title"],
            order_by="sales_district_code asc",
        )

        return {
            "status_code": 200,
            "message": "success",
            "count": len(data),
            "data": data,
        }

    except Exception:
        frappe.log_error(frappe.get_traceback(), "Get Sales Districts Error")
        frappe.local.response["http_status_code"] = 500
        return {
            "status_code": 500,
            "message": "Internal Server Error. Please contact Administrator.",
            "count": 0,
            "data": [],
        }


# ---------------------------------------------------------------------------

@frappe.whitelist(methods=["GET"])
def get_customer_groups(search=None):
    try:
        filters = {
            "customer_group_title": ["is", "set"]
        }

        if search:
            filters["customer_group_name"] = ["like", f"%{search}%"]

        data = frappe.db.get_all(
            "Customer Group",
            filters=filters,
            fields=[
                "name",
                "customer_group_name",
                "customer_group_title"
            ],
            order_by="customer_group_name asc",
        )

        return {
            "status_code": 200,
            "message": "success",
            "count": len(data),
            "data": data,
        }

    except Exception:
        frappe.log_error(
            frappe.get_traceback(),
            "Get Customer Groups Error"
        )

        frappe.local.response["http_status_code"] = 500

        return {
            "status_code": 500,
            "message": "Internal Server Error. Please contact Administrator.",
            "count": 0,
            "data": [],
        }


# ---------------------------------------------------------------------------
# Customer Registration
# ---------------------------------------------------------------------------

@frappe.whitelist(methods=["POST"])
def create_customer(**kwargs):
    try:
        denied = _sales_org_denied(kwargs.get("sales_organization"))
        if denied:
            return denied

        cust_group = frappe.db.get_value("Customer Group", kwargs.get("customer_group"), "customer_group_name")
        duplicate = frappe.db.exists(
            "Customer Registration",
            {
                "customer_name": kwargs.get("customer_name"),
                "customer_type": kwargs.get("customer_type"),
                "business_name": kwargs.get("business_name"),
                "tr_number": kwargs.get("tr_number"),
                "trade_licence_number": kwargs.get("custom_trade_license_no"),
                "trade_license_expiry": kwargs.get("trade_license_expiry"),
                "id_type": kwargs.get("id_type"),
                "id_number": kwargs.get("id_number"),
                "street": kwargs.get("custom_street"),
                "area": kwargs.get("custom_area"),
                "emirate_region": kwargs.get("custom_region"),
                "city": kwargs.get("custom_city"),
                "site_code": kwargs.get("site_code"),
                "transportation_zone": kwargs.get("transportation_zone"),
                "customer_group": cust_group,
                "sales_district": kwargs.get("sales_district"),
                "mobile_no": kwargs.get("mobile_no"),
                "sales_organization": kwargs.get("sales_organization"),
                "distribution_channel": kwargs.get("distribution_channel"),
                "division": kwargs.get("division")

            },
        )

        if duplicate:
            frappe.local.response["http_status_code"] = 409
            return {
                "status_code": 409,
                "message": "Customer already exists.",
            }

        # =====================================================
        # CREATE CUSTOMER DOCUMENT
        # =====================================================

        doc = frappe.get_doc({
            "doctype": "Customer Registration",
            "customer_name": kwargs.get("customer_name"),
            "customer_type": kwargs.get("customer_type"),
            "business_name": kwargs.get("business_name"),
            "tr_number": kwargs.get("tr_number"),
            "trade_licence_number": kwargs.get("custom_trade_license_no"),
            "trade_license_expiry": kwargs.get("trade_license_expiry"),
            "id_type": kwargs.get("id_type"),
            "id_number": kwargs.get("id_number"),
            "address": kwargs.get("address"),
            "street": kwargs.get("custom_street"),
            "area": kwargs.get("custom_area"),
            "emirate_region": kwargs.get("custom_region"),
            "city": kwargs.get("custom_city"),
            "email_id": kwargs.get("email_id"),
            "site_code": kwargs.get("site_code"),
            "po_box": kwargs.get("po_box"),
            "transportation_zone": kwargs.get("transportation_zone"),
            "customer_group": cust_group,
            "sales_district": kwargs.get("sales_district"),
            "custom_customer_code": kwargs.get("customer_code"),
            "custom_company_code": kwargs.get("company_code"),
            "mobile_no": kwargs.get("mobile_no"),
            "sales_organization": kwargs.get("sales_organization"),
            "distribution_channel": kwargs.get("distribution_channel"),
            "division": kwargs.get("division"),
        })

        doc.insert(ignore_permissions=True)
        frappe.db.commit()

        # =====================================================
        # SEND CUSTOMER DATA TO SAP
        # =====================================================
        kwargs["customer_group"] = cust_group
        sap_response = create_sap_customer(kwargs)

        # =====================================================
        # SAVE SAP RESPONSE
        # =====================================================

        doc.db_set(
            "customer_details",
            json.dumps(
                sap_response,
                indent=2,
                ensure_ascii=False
            ),
            update_modified=True
        )

        # Copy SAP's result code (data.status: "S" or "E") into Status
        doc.db_set(
            "status",
            _get_sap_status(sap_response) or "",
            update_modified=True
        )
        doc.db_set(
            "custom_customer_code",
            _get_sap_customer_code(sap_response) or doc.custom_customer_code or "",
            update_modified=True
        )

        frappe.db.commit()

        # =====================================================
        # SEND SAVED SAP RESPONSE TO CUSTOMER MASTER API
        # ONLY IF SITE CODE IS PROVIDED
        # =====================================================

        customer_master_response = None

        if kwargs.get("site_code"):
            site_code = str(doc.site_code or "").strip()

            # The Site doctype name is the site code. Its url field holds the full
            # customer master endpoint, including the method path.
            customer_master_url = (
                frappe.db.get_value("Site", site_code, "url") or ""
            ).strip()

            if not customer_master_url:
                customer_master_response = {
                    "success": False,
                    "message": f"No URL configured for site {site_code} in the Site doctype",
                    "customer_master_called": False,
                }
            else:
                print(f"Routing to site {site_code}: {customer_master_url}")

                try:
                    # Get the exact SAP response saved in customer_details
                    saved_sap_response = json.loads(doc.customer_details)

                    sap_response_data = saved_sap_response.get("data", {})

                    if isinstance(sap_response_data, list):
                        sap_response_data = sap_response_data[0] if sap_response_data else {}

                    if not isinstance(sap_response_data, dict):
                        sap_response_data = {}

                    sap_status = sap_response_data.get("status")
                    sap_message = sap_response_data.get("message")
                    sap_code = sap_response_data.get("code")

                    print(f"DEBUG: SAP Status={sap_status}, Code={sap_code}")

                    if sap_status == "E":
                        print("SAP returned an error. Customer Master API will NOT be called.")
                        customer_master_response = {
                            "success": False,
                            "message": sap_message,
                            "code": sap_code,
                            "sap_status": sap_status,
                            "customer_master_called": False,
                        }
                    else:
                        # Extract customer data, handling the nested structure
                        customer_data = sap_response_data.get("data")

                        if customer_data is None:
                            customer_data = sap_response_data

                        if isinstance(customer_data, list):
                            customer_data = customer_data[0] if customer_data else {}

                        if not isinstance(customer_data, dict):
                            customer_master_response = {
                                "success": False,
                                "message": "Invalid customer data in saved SAP response",
                                "customer_master_called": False,
                            }
                        else:
                            custom_customer_code = customer_data.get("custom_customer_code")

                            if not custom_customer_code:
                                customer_master_response = {
                                    "success": False,
                                    "message": "custom_customer_code is missing from SAP response",
                                    "customer_master_called": False,
                                }
                            else:
                                # Convert fields the Customer doctype expects as child tables into lists
                                list_fields = [
                                    "credit_limits",
                                    "custom_customer_company",
                                    "custom_distribution_channel",
                                    "addr_list",
                                    "contact_list",
                                    "sales_team",
                                    "custom_mop",
                                ]

                                for field in list_fields:
                                    value = customer_data.get(field)

                                    if value is None or not isinstance(value, (list, dict)):
                                        customer_data[field] = []
                                    elif isinstance(value, dict):
                                        customer_data[field] = [value]

                                # Mandatory defaults for the Customer doctype
                                if not customer_data.get("customer_type"):
                                    customer_data["customer_type"] = "Company"

                                if not customer_data.get("default_currency"):
                                    customer_data["default_currency"] = "AED"

                                if not customer_data.get("customer_group"):
                                    customer_data["customer_group"] = "Default"

                                customer_data["X-Source-Site"] = site_code

                                customer_master_payload = {"data": [customer_data]}

                                print(f"DEBUG: CUSTOMER MASTER PAYLOAD for {customer_master_url}:")
                                print(json.dumps(customer_master_payload, indent=2, ensure_ascii=False, default=str))

                                response = requests.post(
                                    customer_master_url,
                                    json=customer_master_payload,
                                    headers={
                                        "Content-Type": "application/json",
                                        "Accept": "application/json",
                                    },
                                    timeout=30,
                                )

                                print(f"DEBUG: CUSTOMER MASTER HTTP STATUS: {response.status_code}")
                                print(f"DEBUG: CUSTOMER MASTER RESPONSE: {response.text}")

                                try:
                                    response_data = response.json()
                                except ValueError:
                                    response_data = {"raw_response": response.text}

                                customer_master_response = {
                                    "success": response.ok,
                                    "status_code": response.status_code,
                                    "data": response_data,
                                    "customer_master_called": True,
                                }

                except requests.exceptions.RequestException as e:
                    print(f"DEBUG: Network Error: {str(e)}")
                    frappe.log_error(
                        frappe.get_traceback(),
                        "Customer Master API Network Error"
                    )

                    customer_master_response = {
                        "success": False,
                        "status_code": 500,
                        "message": f"Network error: {str(e)}",
                        "customer_master_called": True,
                        "error_type": type(e).__name__
                    }

                except Exception as e:
                    print(f"DEBUG: Processing Error: {str(e)}")
                    frappe.log_error(
                        frappe.get_traceback(),
                        "Customer Master Processing Error"
                    )

                    customer_master_response = {
                        "success": False,
                        "status_code": 500,
                        "message": str(e),
                        "customer_master_called": False
                    }

        else:
            customer_master_response = {
                "success": False,
                "message": "Site code not provided",
                "customer_master_called": False
            }

        # =====================================================
        # RETURN RESPONSE
        # =====================================================

        return {
            "status_code": 200,
            "message": "Customer Created Successfully",
            "name": doc.name,
            "sap_response": sap_response,
            "customer_master_response": customer_master_response
        }

    except Exception:
        frappe.log_error(
            frappe.get_traceback(),
            "Customer Creation Error"
        )

        frappe.local.response["http_status_code"] = 500

        return {
            "status_code": 500,
            "message": "Internal Server Error. Please contact Administrator.",
        }


@frappe.whitelist(methods=["GET"])
def get_customer_list(page=1, page_size=20, search=None, status_filter="all"):
    try:
        page = int(page)
        page_size = int(page_size)

        if page < 1:
            page = 1

        if page_size < 1:
            page_size = 20

        offset = (page - 1) * page_size
        status_filter = (status_filter or "all").strip().lower()

        # ---------------------------------------------------------
        # Extended customers come from Activate Customer
        # ---------------------------------------------------------

        if status_filter == "extended":
            return _get_extended_customer_list(page, page_size, offset, search)

        filters = {}
        or_filters = []

        # ---------------------------------------------------------
        # SAP status filter
        # ---------------------------------------------------------

        if status_filter == "success":
            filters["status"] = "S"
        elif status_filter == "failed":
            filters["status"] = ["in", ["E", "W", "A", "I"]]

        # ---------------------------------------------------------
        # Only the user's allowed sales organizations
        # ---------------------------------------------------------

        if "System Manager" not in frappe.get_roles():
            allowed = get_allowed_sales_org_names()
            if not allowed:
                return _empty_customer_list(page, page_size)
            filters["sales_organization"] = ["in", allowed]

        # ---------------------------------------------------------
        # Search
        # ---------------------------------------------------------

        if search:
            search = search.strip()

            if search:
                like_search = f"%{search}%"

                or_filters = [
                    ["customer_name", "like", like_search],
                    ["customer_type", "like", like_search],
                    ["business_name", "like", like_search],
                    ["trade_licence_number", "like", like_search],
                    ["tr_number", "like", like_search],
                    ["id_type", "like", like_search],
                    ["id_number", "like", like_search],
                    ["street", "like", like_search],
                    ["area", "like", like_search],
                    ["emirate_region", "like", like_search],
                    ["city", "like", like_search],
                    ["email_id", "like", like_search],
                    ["po_box", "like", like_search],
                    ["transportation_zone", "like", like_search],
                    ["customer_group", "like", like_search],
                    ["sales_district", "like", like_search],
                    ["sales_office", "like", like_search],
                    ["status", "like", like_search],
                    ["custom_customer_code", "like", like_search],
                    ["sales_organization", "like", like_search],
                    ["distribution_channel", "like", like_search],
                    ["division", "like", like_search],
                ]

        # ---------------------------------------------------------
        # Fetch customer data
        # ---------------------------------------------------------

        data = frappe.get_all(
            "Customer Registration",
            filters=filters,
            or_filters=or_filters,
            fields=[
                "name",
                "customer_name",
                "customer_type",
                "business_name",
                "tr_number",
                "trade_licence_number",
                "street",
                "area",
                "emirate_region",
                "city",
                "email_id",
                "po_box",
                "transportation_zone",
                "customer_group",
                "sales_district",
                "sales_office",
                "customer_details",
                "status",
                "trade_license_expiry",
                "id_type",
                "id_number",
                "custom_customer_code",
                "sales_organization",
                "distribution_channel",
                "division",
            ],
            order_by="creation desc",
            limit_start=offset,
            limit_page_length=page_size,
        )

        # ---------------------------------------------------------
        # Count
        # ---------------------------------------------------------

        total = len(
            frappe.get_all(
                "Customer Registration",
                filters=filters,
                or_filters=or_filters,
                fields=["name"],
            )
        )

        # ---------------------------------------------------------
        # Response
        # ---------------------------------------------------------

        return {
            "status_code": 200,
            "message": "success",
            "page": page,
            "page_size": page_size,
            "total": total,
            "total_pages": (total + page_size - 1) // page_size,
            "count": len(data),
            "data": data,
        }

    except Exception:
        frappe.log_error(frappe.get_traceback(), "Get Customer List Error")
        frappe.local.response["http_status_code"] = 500

        return {
            "status_code": 500,
            "message": "Internal Server Error. Please contact Administrator.",
            "count": 0,
            "data": [],
        }


def _empty_customer_list(page, page_size):
    return {
        "status_code": 200,
        "message": "success",
        "page": page,
        "page_size": page_size,
        "total": 0,
        "total_pages": 0,
        "count": 0,
        "data": [],
    }


def _as_dict(value):
    """SAP sometimes returns a single object, sometimes a list. Always return one dict."""
    if isinstance(value, list):
        return value[0] if value and isinstance(value[0], dict) else {}
    return value if isinstance(value, dict) else {}


def _as_list(value):
    if isinstance(value, list):
        return [v for v in value if isinstance(v, dict)]
    return [value] if isinstance(value, dict) else []


def _first(*values):
    """First non-empty value, as a string."""
    for v in values:
        if v is not None and str(v).strip() != "":
            return str(v).strip()
    return ""


def _sap_customer_from_saved_response(raw):
    """
    Activate Customer saves: { success, status_code, data: <SAP body> }
    SAP body:               { data: <customer>, status, code, message }
    Returns the <customer> dict, or {}.
    """
    try:
        wrapper = json.loads(raw) if isinstance(raw, str) else (raw or {})
    except ValueError:
        return {}

    sap_body = _as_dict(wrapper.get("data"))
    return _as_dict(sap_body.get("data"))


def _matching_sales_area(customer, sales_org, channel, division):
    """Pick the custom_distribution_channel row for the activated sales area."""
    rows = _as_list(customer.get("custom_distribution_channel"))

    for row in rows:
        if (
            str(row.get("salesorganization") or "").strip() == str(sales_org or "").strip()
            and str(row.get("dccode") or "").strip() == str(channel or "").strip()
            and str(row.get("division") or "").strip() == str(division or "").strip()
        ):
            return row

    # Fallback: same sales organization, any channel/division
    for row in rows:
        if str(row.get("salesorganization") or "").strip() == str(sales_org or "").strip():
            return row

    return rows[0] if rows else {}


def _get_extended_customer_list(page, page_size, offset, search=None):
    """Customers successfully extended from the Activate Customer page (SAP status S)."""
    filters = {"status": "S"}

    if "System Manager" not in frappe.get_roles():
        allowed = get_allowed_sales_org_names()
        if not allowed:
            return _empty_customer_list(page, page_size)
        filters["sales_organization"] = ["in", allowed]

    or_filters = []
    if search and search.strip():
        like = f"%{search.strip()}%"
        or_filters = [
            ["customer_code", "like", like],
            ["sales_organization", "like", like],
            ["distribution_channel", "like", like],
            ["division", "like", like],
            ["sap_message", "like", like],
        ]

    rows = frappe.get_all(
        "Activate Customer",
        filters=filters,
        or_filters=or_filters,
        fields=[
            "name",
            "customer_code",
            "sales_organization",
            "distribution_channel",
            "division",
            "sap_response",
            "creation",
        ],
        order_by="creation desc",
        limit_start=offset,
        limit_page_length=page_size,
    )

    total = len(
        frappe.get_all(
            "Activate Customer",
            filters=filters,
            or_filters=or_filters,
            fields=["name"],
        )
    )

    # Registration details for customers that were also registered in this system
    codes = [r.customer_code for r in rows if r.customer_code]
    registered = {}

    if codes:
        for c in frappe.get_all(
            "Customer Registration",
            filters={"custom_customer_code": ["in", codes]},
            fields=[
                "name",
                "customer_name",
                "customer_type",
                "business_name",
                "tr_number",
                "trade_licence_number",
                "street",
                "area",
                "emirate_region",
                "city",
                "email_id",
                "po_box",
                "transportation_zone",
                "customer_group",
                "sales_district",
                "sales_office",
                "custom_customer_code",
            ],
        ):
            registered.setdefault(c.custom_customer_code, c)

    data = []
    for r in rows:
        reg = registered.get(r.customer_code) or {}

        # Details returned by SAP when the customer was activated
        sap = _sap_customer_from_saved_response(r.sap_response)
        addr = _as_dict(sap.get("addr_list"))
        contact = _as_dict(sap.get("contact_list"))
        area_row = _matching_sales_area(
            sap, r.sales_organization, r.distribution_channel, r.division
        )

        # SAP data first (it is the latest), registration data as fallback
        data.append({
            "name": reg.get("name"),  # only set if registered here (enables Edit)
            "custom_customer_code": r.customer_code,
            "customer_name": _first(sap.get("customer_name"), reg.get("customer_name")),
            "business_name": _first(
                sap.get("custom_customer_name_a"),
                sap.get("custom_customer_name_b"),
                reg.get("business_name"),
            ),
            "customer_type": _first(sap.get("customer_type"), reg.get("customer_type")),
            "tr_number": _first(sap.get("custom_vat_reg_no"), sap.get("tax_id"), reg.get("tr_number")),
            "trade_licence_number": _first(
                sap.get("custom_trade_license_no"), reg.get("trade_licence_number")
            ),
            "street": _first(addr.get("address_line1"), addr.get("custom_street"), reg.get("street")),
            "area": _first(addr.get("address_line2"), addr.get("county"), reg.get("area")),
            "emirate_region": _first(addr.get("emirate"), addr.get("state"), reg.get("emirate_region")),
            "city": _first(addr.get("city"), reg.get("city")),
            "email_id": _first(
                sap.get("email_id"), addr.get("email_id"), contact.get("email_id"), reg.get("email_id")
            ),
            "mobile_no": _first(sap.get("mobile_no"), contact.get("mobile_no")),
            "po_box": _first(addr.get("custom_po_box_no"), reg.get("po_box")),
            "transportation_zone": _first(
                addr.get("custom_transportation_zone_code"), reg.get("transportation_zone")
            ),
            "customer_group": _first(area_row.get("customergroupcode"), reg.get("customer_group")),
            "sales_district": _first(area_row.get("salesdistrictcode"), reg.get("sales_district")),
            "sales_office": _first(area_row.get("sales_office"), reg.get("sales_office")),
            "sales_organization": r.sales_organization,
            "distribution_channel": r.distribution_channel,
            "division": r.division,
            "status": "S",
            "is_extended": 1,
            "extended_on": r.creation,
        })

    return {
        "status_code": 200,
        "message": "success",
        "page": page,
        "page_size": page_size,
        "total": total,
        "total_pages": (total + page_size - 1) // page_size,
        "count": len(data),
        "data": data,
    }

def resolve_customer_group_code(value):
    """
    Accepts a Customer Group ID (hash, e.g. 'qeoqlbl4be') or a code (e.g. '13')
    and returns the code that Customer Registration stores.
    """
    value = (value or "").strip()
    if not value:
        return ""

    # Value is the Customer Group's name/ID (hash) → return its code
    code = frappe.db.get_value("Customer Group", value, "customer_group_name")
    if code:
        return code

    # Already a code (or unknown) → keep as-is
    return value


# Frontend key → Customer Registration fieldname
CUSTOMER_UPDATE_FIELD_MAP = {
    "customer_name": "customer_name",
    "business_name": "business_name",
    "tr_number": "tr_number",
    "custom_trade_license_no": "trade_licence_number",
    "trade_license_expiry": "trade_license_expiry",
    "id_type": "id_type",
    "id_number": "id_number",
    "address": "address",
    "custom_street": "street",
    "custom_area": "area",
    "custom_region": "emirate_region",
    "custom_city": "city",
    "email_id": "email_id",
    "po_box": "po_box",
    "site_code": "site_code",
    "transportation_zone": "transportation_zone",
    "customer_group": "customer_group",
    "sales_district": "sales_district",
    "customer_code": "custom_customer_code",
    "company_code": "custom_company_code",
    "sales_organization": "sales_organization",
    "distribution_channel": "distribution_channel",
    "division": "division",
}


@frappe.whitelist(methods=["POST"])
def update_customer(**kwargs):
    try:
        name = (kwargs.get("name") or "").strip()

        if not name:
            frappe.local.response["http_status_code"] = 400
            return {
                "status_code": 400,
                "message": "Customer record name is required for update.",
            }

        doc = frappe.get_doc("Customer Registration", name)

        denied = _sales_org_denied(doc.sales_organization)
        if denied:
            return denied

        # ...and to the new one, if it is being changed
        if "sales_organization" in kwargs:
            denied = _sales_org_denied((kwargs.get("sales_organization") or "").strip())
            if denied:
                return denied

        # Only update fields the frontend actually sent,
        # so fields missing from the form are not wiped out.
        for request_key, fieldname in CUSTOMER_UPDATE_FIELD_MAP.items():
            if request_key not in kwargs:
                continue

            value = kwargs.get(request_key)

            if isinstance(value, str):
                value = value.strip()

            if request_key == "customer_group":
                value = resolve_customer_group_code(value)

            doc.set(fieldname, value)

        doc.save(ignore_permissions=True)
        frappe.db.commit()

        return {
            "status_code": 200,
            "message": "Customer Updated Successfully",
            "name": doc.name,
        }

    except frappe.DoesNotExistError:
        frappe.local.response["http_status_code"] = 404
        return {
            "status_code": 404,
            "message": f"Customer Registration '{kwargs.get('name')}' not found.",
        }

    except Exception:
        frappe.log_error(frappe.get_traceback(), "Customer Update Error")
        frappe.local.response["http_status_code"] = 500
        return {
            "status_code": 500,
            "message": "Internal Server Error. Please contact Administrator.",
        }


# Emirate Master API
# ---------------------------------------------------------------------------
@frappe.whitelist(methods=["GET"])
def get_emirates(search=None):
    """
    Fetch all Emirate master records.

    Optional Parameters
    -------------------
    search : str
        Filter emirates by name or description.

    Returns
    -------
    {
        "status_code": 200,
        "message": "success",
        "count": <int>,
        "data": [
            {
                "name": "AUH",
                "description": "Abu Dhabi"
            },
            ...
        ]
    }
    """

    try:
        filters = {}

        if search:
            filters = [
                ["Emirate", "name", "like", f"%{search}%"],
            ]

        data = frappe.db.get_all(
            "Emirate",
            filters=filters,
            fields=["name", "description"],
            order_by="name asc",
        )

        return {
            "status_code": 200,
            "message": "success",
            "count": len(data),
            "data": data,
        }

    except Exception:
        frappe.log_error(
            frappe.get_traceback(),
            "Get Emirates Error"
        )

        frappe.local.response["http_status_code"] = 500

        return {
            "status_code": 500,
            "message": "Internal Server Error. Please contact Administrator.",
            "count": 0,
            "data": [],
        }


# site code

@frappe.whitelist(methods=["GET"])
def get_site_code(search=None):
    try:
        filters = {}

        if search:
            filters["site_code"] = ["like", f"%{search}%"]

        data = frappe.db.get_all(
            "Site",
            filters=filters,
            fields=["site_code"],
            order_by="site_code asc",
        )

        return {
            "status_code": 200,
            "message": "success",
            "count": len(data),
            "data": data,
        }

    except Exception:
        frappe.log_error(
            frappe.get_traceback(),
            "Get Site Code Error"
        )

        frappe.local.response["http_status_code"] = 500

        return {
            "status_code": 500,
            "message": "Internal Server Error. Please contact Administrator.",
            "count": 0,
            "data": [],
        }



@frappe.whitelist(methods=["GET"])
def get_id_types(search=None):
    """
    Fetch all ID Type master records.

    Optional Parameters
    -------------------
    search : str
        Filter ID types by name or id_type.

    Returns
    -------
    {
        "status_code": 200,
        "message": "success",
        "count": <int>,
        "data": [
            {
                "name": "Passport",
                "id_type": "Passport"
            },
            ...
        ]
    }
    """

    try:
        or_filters = []

        if search:
            or_filters = [
                ["ID TYPE", "name", "like", f"%{search}%"],
                ["ID TYPE", "id_type", "like", f"%{search}%"],
            ]

        data = frappe.db.get_all(
            "ID TYPE",
            or_filters=or_filters,
            fields=["name", "id_type"],
            order_by="id_type asc",
        )

        return {
            "status_code": 200,
            "message": "success",
            "count": len(data),
            "data": data,
        }

    except Exception:
        frappe.log_error(
            frappe.get_traceback(),
            "Get ID Types Error"
        )

        frappe.local.response["http_status_code"] = 500

        return {
            "status_code": 500,
            "message": "Internal Server Error. Please contact Administrator.",
            "count": 0,
            "data": [],
        }


@frappe.whitelist(methods=["GET"])
def get_sales_organization(search=None):
    """
    Fetch all Sales Organization master records.

    Optional Parameters
    -------------------
    search : str
        Filter Sales Organizations by name or sales_organization.

    Returns
    -------
    {
        "status_code": 200,
        "message": "success",
        "count": <int>,
        "data": [
            {
                "name": "1000",
                "sales_organization": "1000"
            },
            ...
        ]
    }
    """

    try:
        or_filters = []

        if search:
            or_filters = [
                ["Sales Organization", "name", "like", f"%{search}%"],
                ["Sales Organization", "sales_organization", "like", f"%{search}%"],
            ]

        data = frappe.db.get_all(
            "Sales Organization",
            or_filters=or_filters,
            fields=["name", "sales_organization"],
            order_by="sales_organization asc",
        )

        return {
            "status_code": 200,
            "message": "success",
            "count": len(data),
            "data": data,
        }

    except Exception:
        frappe.log_error(
            frappe.get_traceback(),
            "Get Sales Organization Error"
        )

        frappe.local.response["http_status_code"] = 500

        return {
            "status_code": 500,
            "message": "Internal Server Error. Please contact Administrator.",
            "count": 0,
            "data": [],
        }



@frappe.whitelist(methods=["GET"])
def get_distribution_channel(search=None):
    """
    Fetch all Distribution Channel master records.

    Optional Parameters
    -------------------
    search : str
        Filter Distribution Channels by name or distribution_channel.

    Returns
    -------
    {
        "status_code": 200,
        "message": "success",
        "count": <int>,
        "data": [
            {
                "name": "10",
                "distribution_channel": "10"
            },
            ...
        ]
    }
    """

    try:
        or_filters = []

        if search:
            or_filters = [
                ["Distribution Channel", "name", "like", f"%{search}%"],
                ["Distribution Channel", "distribution_channel", "like", f"%{search}%"],
            ]

        data = frappe.db.get_all(
            "Distribution Channel",
            or_filters=or_filters,
            fields=["name", "distribution_channel"],
            order_by="distribution_channel asc",
        )

        return {
            "status_code": 200,
            "message": "success",
            "count": len(data),
            "data": data,
        }

    except Exception:
        frappe.log_error(
            frappe.get_traceback(),
            "Get Distribution Channel Error"
        )

        frappe.local.response["http_status_code"] = 500

        return {
            "status_code": 500,
            "message": "Internal Server Error. Please contact Administrator.",
            "count": 0,
            "data": [],
        }



@frappe.whitelist(methods=["GET"])
def get_division(search=None):
    """
    Fetch all Division master records.

    Optional Parameters
    -------------------
    search : str
        Filter Divisions by name or division.

    Returns
    -------
    {
        "status_code": 200,
        "message": "success",
        "count": <int>,
        "data": [
            {
                "name": "00",
                "division": "00"
            },
            ...
        ]
    }
    """

    try:
        or_filters = []

        if search:
            or_filters = [
                ["Division", "name", "like", f"%{search}%"],
                ["Division", "division", "like", f"%{search}%"],
            ]

        data = frappe.db.get_all(
            "Division",
            or_filters=or_filters,
            fields=["name", "division"],
            order_by="division asc",
        )

        return {
            "status_code": 200,
            "message": "success",
            "count": len(data),
            "data": data,
        }

    except Exception:
        frappe.log_error(
            frappe.get_traceback(),
            "Get Division Error"
        )

        frappe.local.response["http_status_code"] = 500

        return {
            "status_code": 500,
            "message": "Internal Server Error. Please contact Administrator.",
            "count": 0,
            "data": [],
        }


@frappe.whitelist(methods=["GET"])
def has_site_code_access():
    return {
        "has_access": "Customer Site Code Access" in frappe.get_roles(),
    }


def get_allowed_sales_org_names(user=None):
    user = user or frappe.session.user
    if not frappe.db.exists("User Sales Org Mapping", user):
        return []

    doc = frappe.get_doc("User Sales Org Mapping", user)
    return [row.sales_organization for row in doc.sales_organizations if row.allowed]


def _sales_org_denied(sales_org):
    if "System Manager" in frappe.get_roles():
        return None

    if not sales_org or sales_org not in get_allowed_sales_org_names():
        frappe.local.response["http_status_code"] = 403
        return {
            "status_code": 403,
            "message": "You are not allowed to use this Sales Organization.",
        }
    return None


@frappe.whitelist()
def get_user_sales_organizations(search=""):
    filters = {}

    if "System Manager" not in frappe.get_roles():
        names = get_allowed_sales_org_names()
        if not names:
            return {"data": []}
        filters["name"] = ["in", names]

    or_filters = None
    if search:
        or_filters = [
            ["name", "like", f"%{search}%"],
            ["sales_organization", "like", f"%{search}%"],
        ]

    data = frappe.get_all(
        "Sales Organization",
        filters=filters,
        or_filters=or_filters,
        fields=["name", "sales_organization"],
        order_by="name asc",
    )
    return {"data": data}

    