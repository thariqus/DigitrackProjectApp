from . import __version__ as app_version

app_name = "jh_digitrack"
app_title = "JH Digitrack"
app_publisher = "Bytsolv"
app_description = "Digitrack"
app_email = "tech@bytsolv"
app_license = "unlicense"

# Apps
# ------------------

# required_apps = []

# Each item in the list will be shown as an app in the apps page
add_to_apps_screen = [
    {
        "name": "jh_digitrack",
        "logo": "/assets/jh_digitrack/images/jh-logo.png",
        "title": "JH Digitrack",
        "route": "/jh-digitrack",
        "has_permission": "jh_digitrack.api.permission.has_app_permission",
    }
]

# Includes in <head>
# ------------------

# include js, css files in header of desk.html
app_include_css = ["/assets/jh_digitrack/css/numbercards_hide.css","/assets/jh_digitrack/css/workspace_navbar8.css","/assets/jh_digitrack/css/workspaces_charts.css",]
app_include_js = [
    "/assets/jh_digitrack/js/html_sanitizer.js",
    "/assets/jh_digitrack/js/file_upload_validator.js",
    "/assets/jh_digitrack/js/workspaces_button_hide2.js"
]

# include js, css files in header of web template
# web_include_css = "/assets/jh_digitrack/css/jh_digitrack.css"
# web_include_js = "/assets/jh_digitrack/js/jh_digitrack.js"

# include custom scss in every website theme (without file extension ".scss")
# website_theme_scss = "jh_digitrack/public/scss/website"

# include js, css files in header of web form
# webform_include_js = {"doctype": "public/js/doctype.js"}
# webform_include_css = {"doctype": "public/css/doctype.css"}

# include js in page
# page_js = {"page" : "public/js/file.js"}

# include js in doctype views
# doctype_js = {"doctype" : "public/js/doctype.js"}
# doctype_list_js = {"doctype" : "public/js/doctype_list.js"}
# doctype_tree_js = {"doctype" : "public/js/doctype_tree.js"}
# doctype_calendar_js = {"doctype" : "public/js/doctype_calendar.js"}

# Svg Icons
# ------------------
# include app icons in desk
# app_include_icons = "jh_digitrack/public/icons.svg"

# Home Pages
# ----------

# application home page (will override Website Settings)
# home_page = "login"

# website user home page (by Role)
# role_home_page = {
# 	"Role": "home_page"
# }

# Generators
# ----------

# automatically create page for each record of this doctype
# website_generators = ["Web Page"]

# Jinja
# ----------

# add methods and filters to jinja environment
# jinja = {
# 	"methods": "jh_digitrack.utils.jinja_methods",
# 	"filters": "jh_digitrack.utils.jinja_filters"
# }

after_migrate = "jh_digitrack.setup.after_migrate.run"

# Installation
# ------------

# before_install = "jh_digitrack.install.before_install"
# after_install = "jh_digitrack.install.after_install"

# Uninstallation
# ------------

# before_uninstall = "jh_digitrack.uninstall.before_uninstall"
# after_uninstall = "jh_digitrack.uninstall.after_uninstall"

# Integration Setup
# ------------------
# To set up dependencies/integrations with other apps
# Name of the app being installed is passed as an argument

# before_app_install = "jh_digitrack.utils.before_app_install"
# after_app_install = "jh_digitrack.utils.after_app_install"

# Integration Cleanup
# -------------------
# To clean up dependencies/integrations with other apps
# Name of the app being uninstalled is passed as an argument

# before_app_uninstall = "jh_digitrack.utils.before_app_uninstall"
# after_app_uninstall = "jh_digitrack.utils.after_app_uninstall"

# Desk Notifications
# ------------------
# See frappe.core.notifications.get_notification_config

# notification_config = "jh_digitrack.notifications.get_notification_config"

# Permissions
# -----------
# Permissions evaluated in scripted ways

permission_query_conditions = {
    "JH Travel Request": "jh_digitrack.permissions.travel_request_query",
    "JH Project": "jh_digitrack.permissions.project_query",
    "JH Project Item": "jh_digitrack.permissions.project_item_query",
    "JH Goal Plan": "jh_digitrack.permissions.goal_plan_query",
    "JH Goal Quarterly Review": "jh_digitrack.permissions.goal_quarterly_review_query",
    "JH Adhoc Request": "jh_digitrack.permissions.adhoc_request_query",
}

has_permission = {
    "JH Project": "jh_digitrack.permissions.project_has_permission",
    "JH Project Item": "jh_digitrack.permissions.project_item_has_permission",
    "JH Goal Plan": "jh_digitrack.permissions.goal_has_permission",
    "JH Goal Quarterly Review": "jh_digitrack.permissions.goal_has_permission",
    "JH Adhoc Request": "jh_digitrack.permissions.adhoc_request_has_permission",
    "File": "jh_digitrack.permissions.adhoc_file_has_permission",
}

# DocType Class
# ---------------
# Override standard doctype classes

# override_doctype_class = {
# 	"ToDo": "custom_app.overrides.CustomToDo"
# }

override_whitelisted_methods = {
    "frappe.core.doctype.user.user.update_password": "jh_digitrack.setup.user_events.update_password",
}

# Document Events
# ---------------
# Hook on document methods and events

doc_events = {
    "User": {
        "before_save": "jh_digitrack.setup.user_events.before_save",
        "validate": "jh_digitrack.jh_digitrack.doc_events.check_pms_employee.validate_pms_user",
    },
    "JH Digitrack Settings": {
        "before_save": "jh_digitrack.jh_digitrack.doc_events.user_manual_route.populate_user_manual",
    },
    "Comment": {
        "before_insert": "jh_digitrack.permissions.check_project_comment",
        "after_insert": "jh_digitrack.jh_digitrack.doc_events.update_comments.update_last_activity_on"
    },
    # File upload validation to prevent malicious file uploads (VAPT fix)
    "File": {
        "before_insert": "jh_digitrack.api.helpers.file_validation.validate_file_before_insert"
    },
    "JH Property Rental Renewal": {
        "on_update": "jh_digitrack.api.helpers.delegation.expire_adhoc_delegations_on_update"
    },
    # Time Sheet assignments follow the Project's Participant List
    "JH Project": {
        "on_update": "jh_digitrack.api.timesheet.sync_project_assignments",
        "on_trash": "jh_digitrack.api.timesheet.remove_project_assignments",
    },
    # An approved LSP is emailed to its distributor (LSP Distributor)
    "Local Sales Promotion": {
        "on_update": "jh_digitrack.api.lsp_distributor.on_lsp_update",
    },
    # Email the assignees of a new Project Item
    "JH Project Item": {
        "after_insert": "jh_digitrack.api.project_items.notify_item_assignees",
        "on_update": "jh_digitrack.api.project_items.notify_added_item_assignees",
    },
}     

# Scheduled Tasks
# ---------------

scheduler_events = {
    # "all": [
    # 	"jh_digitrack.tasks.all"
    # ],
    # "daily": ["jh_digitrack.api.tasks.scheduled_emails"],
    "cron": {
        "10 0 * * *": [
            "jh_digitrack.api.tasks.scheduled_emails"
        ],
        "30 0 * * *": [
            "jh_digitrack.api.tasks.send_emails"
        ],
        "0 1 * * *": [
            "jh_digitrack.api.user_details.get_access_token"
        ],
        "0 7 * * *": [
            "jh_digitrack.api.property_notifications.process_property_notifications"
        ],
        "0 8 * * *": [
            "jh_digitrack.api.project_items.send_scheduled_update_emails",
            "jh_digitrack.api.project_items.send_item_due_today_emails"
        ],
        "0 0 * * *": [
            "jh_digitrack.api.helpers.delegation.check_delegation_expiry"
        ],
        "*/10 * * * *": [
            "jh_digitrack.api.email_gateway.flush_pending_emails"
        ],
        "0 2 * * *": [
            "jh_digitrack.api.email_gateway.purge_old_emails"
        ],
        "0 3 * * *": [
            "jh_digitrack.api.password_policy.flag_users_for_password_reset"
        ],
        "0 */4 * * *": [
            "jh_digitrack.api.pms_review_notifications.send_pending_review_emails"
        ]
    },
    # "hourly": [
    # 	"jh_digitrack.tasks.hourly"
    # ],
    # "weekly": [
    # 	"jh_digitrack.tasks.weekly"
    # ],
    # "monthly": [
    # 	"jh_digitrack.tasks.monthly"
    # ],
    # "cron": {
    #     "0 1 * * *": [
    #         "jh_digitrack.api.user_details.get_access_token"
    #     ]
    # }
}

# Testing
# -------

# before_tests = "jh_digitrack.install.before_tests"

# Overriding Methods
# ------------------------------
#
# override_whitelisted_methods = {
# 	"frappe.desk.doctype.event.event.get_events": "jh_digitrack.event.get_events"
# }
#
# each overriding function accepts a `data` argument;
# generated from the base implementation of the doctype dashboard,
# along with any modifications made in other Frappe apps
# override_doctype_dashboards = {
# 	"Task": "jh_digitrack.task.get_dashboard_data"
# }

# exempt linked doctypes from being automatically cancelled
#
# auto_cancel_exempted_doctypes = ["Auto Repeat"]

# Ignore links to specified DocTypes when deleting documents
# -----------------------------------------------------------

# ignore_links_on_delete = ["Communication", "ToDo"]

# Request Events
# ----------------
# before_request = ["jh_digitrack.utils.before_request"]
# after_request = ["jh_digitrack.utils.after_request"]

# Job Events
# ----------
# before_job = ["jh_digitrack.utils.before_job"]
# after_job = ["jh_digitrack.utils.after_job"]

# User Data Protection
# --------------------

# user_data_fields = [
# 	{
# 		"doctype": "{doctype_1}",
# 		"filter_by": "{filter_by}",
# 		"redact_fields": ["{field_1}", "{field_2}"],
# 		"partial": 1,
# 	},
# 	{
# 		"doctype": "{doctype_2}",
# 		"filter_by": "{filter_by}",
# 		"partial": 1,
# 	},
# 	{
# 		"doctype": "{doctype_3}",
# 		"strict": False,
# 	},
# 	{
# 		"doctype": "{doctype_4}"
# 	}
# ]

# Authentication and authorization
# --------------------------------

# auth_hooks = [
# 	"jh_digitrack.auth.validate"
# ]

# Automatically update python controller files with type annotations for this app.
# export_python_type_annotations = True

# default_log_clearing_doctypes = {
# 	"Logging DocType Name": 30  # days to retain logs
# }

fixtures = [
    {
        "doctype": "Navbar Settings",
    },
    {
        "doctype": "Role",
        "filters": [["role_name", "in", ["JRC Permission","JH Property Department","JH Licensing Team","JH GL Team","idle asset","Customer Registration","PMS Manager","LSP Brand Manager","LSP DGM","LSP Support","Customer Site Code Access","JH Digi Sign"]]],
    },
    {
        "doctype": "Print Format",
        "filters": [["name", "in", ["Property Template"]]],
    },
    {
        "doctype": "JH Email Template",
        "filters": [["name", "in", [
            "J-Reflect Functional Manager Review",
            "J-Reflect Skip Level Manager Review",
            "J-Reflect Evaluation Completed",
            "Property MD FYI",
            "Property MD Approval Request",
            "Project Item Email",
            "LSP Approved to Distributor",
            "Project Item Assigned",
            "Project Item Due Today",
        ]]],
    },
    # Jaleel Stratex LSP Approval: the flow itself is synced by setup/lsp_flow.py on migrate
    {
        "doctype": "Flow Category",
        "filters": [["name", "in", ["Sales"]]],
    },
]

website_route_rules = [
    {"from_route": "/jh-digitrack/<path:app_path>", "to_route": "jh-digitrack"},
    {"from_route": "/PMS/<path:app_path>", "to_route": "PMS"},

]

website_redirects = [
    # LSP Portal used to be linked as a standalone page; it now lives inside the SPA
    {"source": r"/lsp-portal(/.*)?", "target": "/jh-digitrack/lsp-portal"},
]
