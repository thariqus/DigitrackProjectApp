import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import frappe from "@/utils/frappe-client";
import { downloadFile } from "@/utils/download-file";
import type {
  AdhocListRow,
  AdhocRequest,
  EmployeeOption,
  OrderedApprover,
  ParticipationScope,
  RequestInput,
} from "@/types/adhoc";

const API = "jh_digitrack.api.adhoc_approval";
const ROOT = "adhoc";

async function get<T>(method: string, params?: Record<string, unknown>) {
  const res = await frappe.api.get<{ message: T }>(`${API}.${method}`, params);
  return res.message;
}

async function post<T>(method: string, params: Record<string, unknown>) {
  const res = await frappe.api.post<{ message: T }>(`${API}.${method}`, params);
  return res.message;
}

export const useMyRequests = (status: string) =>
  useQuery({
    queryKey: [ROOT, "mine", status],
    queryFn: () => get<AdhocListRow[]>("get_my_requests", status ? { status } : undefined),
    placeholderData: keepPreviousData,
  });

export const useParticipation = (scope: ParticipationScope) =>
  useQuery({
    queryKey: [ROOT, "participation", scope],
    queryFn: () => get<AdhocListRow[]>("get_participation", { scope }),
    placeholderData: keepPreviousData,
  });

export const useApprovalCounts = () =>
  useQuery({
    queryKey: [ROOT, "counts"],
    queryFn: () => get<{ awaiting_me: number; my_open: number }>("get_counts"),
  });

export const useAdhocRequest = (name: string | null) =>
  useQuery({
    queryKey: [ROOT, "request", name],
    queryFn: () => get<AdhocRequest>("get_request", { name }),
    enabled: !!name,
  });

export const useApproverSearch = (search: string) =>
  useQuery({
    queryKey: [ROOT, "approver-search", search],
    queryFn: () => get<EmployeeOption[]>("search_approvers", { search }),
    placeholderData: keepPreviousData,
    staleTime: 60_000,
  });

export const useHierarchyOrder = (employees: string[], enabled: boolean) =>
  useQuery({
    queryKey: [ROOT, "order", employees],
    queryFn: () => get<OrderedApprover[]>("preview_order", { approvers: JSON.stringify(employees) }),
    enabled: enabled && employees.length > 0,
    placeholderData: keepPreviousData,
  });

export const fetchReportingLine = () => get<{ employee: string; full_name: string }[]>("my_reporting_line");

const toPayload = (input: RequestInput) => ({
  subject: input.subject,
  description: input.description,
  has_amount: input.has_amount ? 1 : 0,
  amount: input.has_amount ? input.amount : null,
  currency: input.currency,
  approvers: JSON.stringify(input.approvers),
  sort_by_hierarchy: input.sort_by_hierarchy ? 1 : 0,
});

/** Every change returns the fresh request; store it and refresh the lists and counts. */
function useRequestMutation<V>(run: (vars: V) => Promise<AdhocRequest>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: run,
    onSuccess: (data) => {
      queryClient.setQueryData([ROOT, "request", data.name], data);
      queryClient.invalidateQueries({ queryKey: [ROOT], predicate: (q) => q.queryKey[1] !== "request" });
    },
  });
}

export const useCreateRequest = () =>
  useRequestMutation((input: RequestInput) => post("create_request", toPayload(input)));

export const useResubmitRequest = () =>
  useRequestMutation(({ name, input }: { name: string; input: RequestInput }) =>
    post("resubmit", { name, ...toPayload(input) }),
  );

export const useActOnRequest = () =>
  useRequestMutation(({ name, action, remarks }: { name: string; action: "approve" | "reject"; remarks: string }) =>
    post("act", { name, action, remarks }),
  );

export const useAddApprovers = () =>
  useRequestMutation(({ name, approvers }: { name: string; approvers: string[] }) =>
    post("add_approvers", { name, approvers: JSON.stringify(approvers) }),
  );

export const useRemoveApprover = () =>
  useRequestMutation(({ name, rowName }: { name: string; rowName: string }) =>
    post("remove_approver", { name, row_name: rowName }),
  );

export const useCancelRequest = () =>
  useRequestMutation(({ name, remarks }: { name: string; remarks: string }) => post("cancel", { name, remarks }));

/** Downloads the approvals Excel: one request (name), or a whole tab (scope + status). */
export const downloadApprovals = (params: { scope?: string; name?: string; status?: string }) => {
  const query = new URLSearchParams(Object.entries(params).filter(([, v]) => v) as [string, string][]);
  return downloadFile(`/api/method/${API}.download?${query}`, "Approvals.xlsx", "Could not download the approvals.");
};
