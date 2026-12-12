import { useMutation, useQuery } from "@tanstack/react-query";
import {
  createCustomer,
  updateCustomer,
  getCustomerList,
  getTransportationZones,
  getCustomerGroups,
  getSalesDistricts,
  activateCustomer,
  CustomerPayload,
  getEmirates,
  getSiteCodes,
  confirmCustomerSap,
  getIdTypes,
  getDistributionChannel,
  getDivision,
  ActivateCustomerPayload,
  getSalesOrganization,
  getUserSalesOrganizations,
} from "../api/CustomerApi";

export const useConfirmCustomerSap = () =>
  useMutation({
    mutationFn: (payload: CustomerPayload) => confirmCustomerSap(payload),
  });

export const useCreateCustomer = () =>
  useMutation({
    mutationFn: (payload: CustomerPayload) => createCustomer(payload),
  });

export const useUpdateCustomer = () =>
  useMutation({
    mutationFn: (payload: CustomerPayload) => updateCustomer(payload),
  });

export const useGetCustomerList = (
  page: number = 1,
  page_size: number = 20,
  search: string = "",
  statusFilter: string = "all"
) =>
  useQuery({
    queryKey: ["customerList", page, page_size, search, statusFilter],
    queryFn: () => getCustomerList(page, page_size, search, statusFilter),
  });

export const useTransportationZones = (search: string = "") =>
  useQuery({
    queryKey: ["transportationZones", search],
    queryFn: () => getTransportationZones(search),
  });

export const useCustomerGroups = (search: string = "") =>
  useQuery({
    queryKey: ["customerGroups", search],
    queryFn: () => getCustomerGroups(search),
  });

export const useSalesDistricts = (search: string = "") =>
  useQuery({
    queryKey: ["salesDistricts", search],
    queryFn: () => getSalesDistricts(search),
  });

export const useDistributionChannel = (search: string = "") =>
  useQuery({
    queryKey: ["distributionChannels", search],
    queryFn: () => getDistributionChannel(search),
  });


export const useActivateCustomer = () =>
  useMutation({
    mutationFn: (payload: ActivateCustomerPayload) => activateCustomer(payload),
  });

export const useEmirates = (search: string = "") =>
  useQuery({
    queryKey: ["emirates", search],
    queryFn: () => getEmirates(search),
  });


export const useIdTypes = (search: string = "") =>
  useQuery({
    queryKey: ["idTypes", search],
    queryFn: () => getIdTypes(search),
  });


export const useSalesOrganization = (search: string = "") =>
  useQuery({
    queryKey: ["salesOrganizations", search],
    queryFn: () => getSalesOrganization(search),
  });

export const useDivision = (search: string = "") =>
  useQuery({
    queryKey: ["divisions", search],
    queryFn: () => getDivision(search),
  });
  

export const useSiteCodes = (search: string = "") =>
  useQuery({
    queryKey: ["siteCodes", search],
    queryFn: () => getSiteCodes(search),
  });


export const useUserSalesOrganizations = (search: string = "") =>
  useQuery({
    queryKey: ["userSalesOrganizations", search],
    queryFn: () => getUserSalesOrganizations(search),
  });
