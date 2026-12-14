import frappe from "@/utils/frappe-client";


export interface CustomerPayload {
  [key: string]: string | undefined;
  name?: string;
  customer_name: string;
  business_name: string;
  tr_number?: string;
  custom_trade_license_no?: string;
  address?: string;
  custom_street?: string;
  custom_area?: string;
  custom_region?: string;
  custom_city?: string;
  email_id?: string;
  po_box?: string;
  custom_site_code?: string;
  transportation_zone?: string;
  customer_group?: string;
  sales_district?: string;
  sales_office?: string;
  customer_code?: string;
  id_type?: string;
  id_number?: string;
  company_code?: string;
  sales_organization?: string;
  distribution_channel?: string;
  division?: string;
}


export const confirmCustomerSap = async (payload: CustomerPayload) => {
  const res = await frappe.api.post(
    `${MASTER_MANAGEMENT_API}.create_sap_customer_confirm`,
    { data: payload }
  );

  return res.message;
};


export interface ActivateCustomerResponse {
  status_code: number;
  message: string;
  matched: boolean;
  data?: Record<string, unknown>;
}

export interface TransportationZone {
  name: string;
  transportation_zone_code: string;
  transportation_zone_title: string;
}

export interface CustomerGroup {
  name: string;
  customer_group_name: string;
  customer_group_title: string;
}

export interface SalesDistrict {
  name: string;
  sales_district_code: string;
  sales_district_title: string;
}

/**
 * Emirate master record
 */
export interface Emirate {
  name: string;
  description?: string;
}

export interface SiteCode {
  name: string;
  site_code: string;
  site_name: string;
}

const MASTER_MANAGEMENT_API = "jh_digitrack.api.mastermanagement_api";

/**
 * Create Customer
 */
export const createCustomer = async (payload: CustomerPayload) => {
  const res = await frappe.api.post(
    `${MASTER_MANAGEMENT_API}.create_customer`,
    payload
  );

  return res.message;
};

/**
 * Update Customer
 */
export const updateCustomer = async (payload: CustomerPayload) => {
  const res = await frappe.api.post(
    `${MASTER_MANAGEMENT_API}.update_customer`,
    payload
  );

  return res.message;
};

/**
 * Get Customer List
 */
export const getCustomerList = async (
  page: number = 1,
  page_size: number = 20,
  search: string = "",
  status_filter: string = "all"
) => {
  const res = await frappe.api.get(
    `${MASTER_MANAGEMENT_API}.get_customer_list`,
    { page, page_size, search, status_filter }
  );

  return res.message;
};


/**
 * Get Transportation Zones
 */
export const getTransportationZones = async (
  search: string = ""
): Promise<TransportationZone[]> => {
  const res = await frappe.api.get(
    `${MASTER_MANAGEMENT_API}.get_transportation_zones`,
    {
      search,
    }
  );

  return res.message?.data ?? [];
};

/**
 * Get Customer Groups
 */
export const getCustomerGroups = async (
  search: string = ""
): Promise<CustomerGroup[]> => {
  const res = await frappe.api.get(
    `${MASTER_MANAGEMENT_API}.get_customer_groups`,
    {
      search,
    }
  );

  return res.message?.data ?? [];
};

/**
 * Get Sales Districts
 */
export const getSalesDistricts = async (
  search: string = ""
): Promise<SalesDistrict[]> => {
  const res = await frappe.api.get(
    `${MASTER_MANAGEMENT_API}.get_sales_districts`,
    {
      search,
    }
  );

  return res.message?.data ?? [];
};

/**
 * Get Emirates
 *
 * Fetches Emirate records from the Emirate DocType
 * through the Frappe backend API.
 */
export const getEmirates = async (
  search: string = ""
): Promise<Emirate[]> => {
  const res = await frappe.api.get(
    `${MASTER_MANAGEMENT_API}.get_emirates`,
    {
      search,
    }
  );

  return res.message?.data ?? [];
};

export interface IdType {
  name: string;
  id_type: string;
}

export interface SalesOrganization {
  name: string;
  sales_organization: string;
}


export const getIdTypes = async (
  search: string = ""
): Promise<IdType[]> => {
  const res = await frappe.api.get(
    `${MASTER_MANAGEMENT_API}.get_id_types`,
    { search }
  );

  return res.message?.data ?? [];
};


export interface Division {
  name: string;
  division: string;
}

export const getDivision = async (
  search: string = ""
): Promise<Division[]> => {
  const res = await frappe.api.get(
    `${MASTER_MANAGEMENT_API}.get_division`,
    { search }
  );

  return res.message?.data ?? [];
};



export const getSalesOrganization = async (
  search: string = ""
): Promise<SalesOrganization[]> => {
  const res = await frappe.api.get(
    `${MASTER_MANAGEMENT_API}.get_sales_organization`,
    { search }
  );

  return res.message?.data ?? [];
};

export const getUserSalesOrganizations = async (
  search: string = ""
): Promise<SalesOrganization[]> => {
  const res = await frappe.api.get(
    `${MASTER_MANAGEMENT_API}.get_user_sales_organizations`,
    { search }
  );

  return res.message?.data ?? [];
};


export interface DistributionChannel {
  name: string;
  distribution_channel: string;
}

export const getDistributionChannel = async (
  search: string = ""
): Promise<DistributionChannel[]> => {
  const res = await frappe.api.get(
    `${MASTER_MANAGEMENT_API}.get_distribution_channel`,
    { search }
  );

  return res.message?.data ?? [];
};



export const getSiteCodes = async (
  search: string = ""
): Promise<SiteCode[]> => {
  const res = await frappe.api.get(
    `${MASTER_MANAGEMENT_API}.get_site_code`,
    {
      search,
    }
  );

  return res.message?.data ?? [];
};

/**
 * Activate Customer
 */
export interface ActivateCustomerPayload {
  customer_code: string;
  sales_organization?: string;
  distribution_channel?: string;
  division?: string;
}

export const activateCustomer = async (
  payload: ActivateCustomerPayload
): Promise<ActivateCustomerResponse> => {
  const res = await frappe.api.post(
    `${MASTER_MANAGEMENT_API}.activate_customer`,
    payload
  );

  return res.message;
};
