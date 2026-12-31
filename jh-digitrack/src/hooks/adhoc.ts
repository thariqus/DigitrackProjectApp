import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import frappe from "@/utils/frappe-client";
import { downloadFile } from "@/utils/download-file";
import { serverMessage } from "@/utils/server-message";
import type {
  PageComment,
  SignaturePlacement,
  AdhocAttachment,
  AdhocListRow,
  AdhocTemplate,
  AdhocRequest,
  EmployeeOption,
  OrderedApprover,
  ParticipationScope,
  RequestInput,
  RequestSubmission,
} from "@/types/adhoc";

const API = "jh_digitrack.api.adhoc_approval";
const FILES_API = "jh_digitrack.api.adhoc_attachment";
const TEMPLATE_API = "jh_digitrack.api.adhoc_template";
const ROOT = "adhoc";
const OPEN_REQUEST_REFRESH_MS = 10_000;

async function get<T>(method: string, params?: Record<string, unknown>, api = API) {
  const res = await frappe.api.get<{ message: T }>(`${api}.${method}`, params);
  return res.message;
}

async function post<T>(method: string, params: Record<string, unknown>, api = API) {
  const res = await frappe.api.post<{ message: T }>(`${api}.${method}`, params);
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
    // Others change an open request too (who must sign, whose turn it is), so keep it fresh.
    refetchInterval: (query) => (query.state.data?.status === "Pending" ? OPEN_REQUEST_REFRESH_MS : false),
  });

export const useApproverSearch = (search: string) =>
  useQuery({
    queryKey: [ROOT, "approver-search", search],
    queryFn: () => get<EmployeeOption[]>("search_approvers", { search }),
    placeholderData: keepPreviousData,
    staleTime: 60_000,
  });

/** The people ordered by the reporting chain, most junior first. */
export const fetchHierarchyOrder = (employees: string[]) =>
  get<OrderedApprover[]>("preview_order", { approvers: JSON.stringify(employees) });

/** problem: why that manager cannot be an approver. */
export const fetchReportingLine = () => get<{ employee: string; full_name: string; problem: string | null }[]>("my_reporting_line");

export const useCurrencies = (enabled: boolean) =>
  useQuery({ queryKey: ["adhoc-currencies"], queryFn: () => get<string[]>("list_currencies"), enabled, staleTime: Infinity });

const toPayload = (input: RequestInput) => ({
  subject: input.subject,
  description: input.description,
  has_amount: input.has_amount ? 1 : 0,
  amount: input.has_amount ? input.amount : null,
  currency: input.currency,
  levels: JSON.stringify(input.levels),
});

const toSubmission = ({ files, removedFiles, notifyApprovers, ...input }: RequestSubmission) => ({
  ...toPayload(input),
  files: JSON.stringify(files),
  notify_approvers: notifyApprovers ? 1 : 0,
  ...(removedFiles?.length ? { removed_files: JSON.stringify(removedFiles) } : {}),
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
    // A refused action usually means someone changed the request meanwhile: show how it is now.
    onError: () => queryClient.invalidateQueries({ queryKey: [ROOT, "request"] }),
  });
}

export const useCreateRequest = () =>
  useRequestMutation((input: RequestSubmission) => post("create_request", toSubmission(input)));

export const useResubmitRequest = () =>
  useRequestMutation(({ name, input }: { name: string; input: RequestSubmission }) =>
    post("resubmit", { name, ...toSubmission(input) }),
  );

interface ActVars {
  name: string;
  action: "approve" | "reject";
  remarks: string;
  /** Approving: the attachments I had open, so changed files are never approved unseen. */
  filesSeen?: string[];
  /** Approving a request that needs signing: my signature and where it goes on each PDF. */
  signature?: string;
  placements?: SignaturePlacement[];
  comments?: PageComment[];
}

export const useActOnRequest = () =>
  useRequestMutation(({ name, action, remarks, filesSeen, signature, placements = [], comments = [] }: ActVars) =>
    post("act", {
      name,
      action,
      remarks,
      ...(filesSeen ? { files_seen: JSON.stringify(filesSeen) } : {}),
      ...(signature ? {
        signature,
        placements: JSON.stringify(placements.map(({ file, page, x, y, w, h }) => ({ file, page, x, y, w, h }))),
        comments: JSON.stringify(comments.map(({ file, page, x, y, w, text }) => ({ file, page, x, y, w, text }))),
      } : {}),
    }),
  );

export const useAddApprovers = () =>
  useRequestMutation(({ name, approvers, sign, level }: { name: string; approvers: string[]; sign: boolean; /** Left out: a new last level. */ level?: number }) =>
    post("add_approvers", { name, approvers: JSON.stringify(approvers), ...(sign ? { signers: JSON.stringify(approvers) } : {}), ...(level ? { level } : {}) }),
  );

export const useReassign = () =>
  useRequestMutation(({ name, employee, remarks }: { name: string; employee: string; remarks: string }) =>
    post("reassign", { name, employee, remarks }),
  );

export const useRemoveApprover = () =>
  useRequestMutation(({ name, rowName }: { name: string; rowName: string }) =>
    post("remove_approver", { name, row_name: rowName }),
  );

export const useRemoveLevel = () =>
  useRequestMutation(({ name, level }: { name: string; level: number }) => post("remove_level", { name, level }));

/** For one approver (rowName) or everyone still to act in a level. */
export const useSetMustSign = () =>
  useRequestMutation(({ name, rowName, level, mustSign }: { name: string; rowName?: string; level?: number; mustSign: boolean }) =>
    post("set_must_sign", { name, ...(level ? { level } : { row_name: rowName }), must_sign: mustSign ? 1 : 0 }),
  );

export const useCancelRequest = () =>
  useRequestMutation(({ name, remarks }: { name: string; remarks: string }) => post("cancel", { name, remarks }));

/** Downloads the approvals Excel: one request (name), or a whole tab (scope + status). */
export const downloadApprovals = (params: { scope?: string; name?: string; status?: string }) => {
  const query = new URLSearchParams(Object.entries(params).filter(([, v]) => v) as [string, string][]);
  return downloadFile(`/api/method/${API}.download?${query}`, "Approvals.xlsx", "Could not download the approvals.");
};

/** One request as a PDF: title, description, amount, approvers with dates, history. */
export const downloadRequestPdf = (name: string) =>
  downloadFile(`/api/method/${API}.download_pdf?${new URLSearchParams({ name })}`, `${name}.pdf`, "Could not create the PDF.");

// ---------------------------------------------------------------------------
// Attachments
// ---------------------------------------------------------------------------

/** Kept in step with ADHOC_REQUEST_* in helpers/file_validation.py; the server checks again. */
export const ATTACHMENT_EXTENSIONS = ["pdf", "doc", "docx", "xls", "xlsx", "csv", "ppt", "pptx", "png", "jpg", "jpeg"];
export const ATTACHMENT_MAX_MB = 5;

/** Why a file cannot be attached, or null when it looks fine. */
export function attachmentProblem(file: File): string | null {
  const ext = file.name.includes(".") ? file.name.split(".").pop()!.toLowerCase() : "";
  if (!ATTACHMENT_EXTENSIONS.includes(ext)) return `${file.name}: only PDF, Word, Excel, CSV, PowerPoint, PNG or JPEG files.`;
  if (file.size > ATTACHMENT_MAX_MB * 1024 * 1024) return `${file.name} is larger than ${ATTACHMENT_MAX_MB}MB.`;
  if (file.size === 0) return `${file.name} is empty.`;
  return null;
}

/** Uploads one file; the server runs the type, content and size checks. */
async function uploadFile<T>(method: string, file: File, params: Record<string, string> = {}) {
  const body = new FormData();
  Object.entries(params).forEach(([key, value]) => body.append(key, value));
  body.append("file", file, file.name);
  const csrf = (window as unknown as { csrf_token?: string }).csrf_token;
  const res = await fetch(`/api/method/${FILES_API}.${method}`, {
    method: "POST",
    body,
    credentials: "include",
    headers: csrf && csrf !== "{{ csrf_token }}" ? { "X-Frappe-CSRF-Token": csrf } : undefined,
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(serverMessage(data) || `Could not attach ${file.name}.`);
  return data.message as T;
}

export const uploadAttachment = (name: string, file: File) =>
  uploadFile<AdhocAttachment[]>("upload_attachment", file, { name });

/** Uploads a file for a request that is not sent yet; returns the File name to send with it. */
export const uploadDraft = async (file: File) => (await uploadFile<{ name: string }>("upload_draft", file)).name;

/** Uploads each file in turn; returns the names that failed with their reasons. */
export async function uploadAttachments(name: string, files: File[]) {
  const failed: string[] = [];
  for (const file of files) {
    try {
      await uploadAttachment(name, file);
    } catch (error) {
      failed.push((error as Error).message);
    }
  }
  return failed;
}

export const useUploadAttachments = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ name, files }: { name: string; files: File[] }) => uploadAttachments(name, files),
    onSettled: (_data, _error, { name }) => queryClient.invalidateQueries({ queryKey: [ROOT, "request", name] }),
  });
};

export const useRemoveAttachment = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ name, file }: { name: string; file: string }) => post("remove_attachment", { name, file }, FILES_API),
    onSuccess: (_data, { name }) => queryClient.invalidateQueries({ queryKey: [ROOT, "request", name] }),
  });
};

export const downloadAttachment = (name: string, file: AdhocAttachment) =>
  downloadFile(
    `/api/method/${FILES_API}.download_attachment?${new URLSearchParams({ name, file: file.name })}`,
    file.file_name,
    `Could not download ${file.file_name}.`,
  );

// ---------------------------------------------------------------------------
// Templates
// ---------------------------------------------------------------------------

const TEMPLATES_KEY = [ROOT, "templates"];

export const useTemplates = (enabled = true) =>
  useQuery({ queryKey: TEMPLATES_KEY, queryFn: () => get<AdhocTemplate[]>("list_templates", undefined, TEMPLATE_API), enabled });

export const useSaveTemplate = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ templateName, input }: { templateName: string; input: RequestInput }) =>
      post<AdhocTemplate>("save_template", { template_name: templateName, ...toPayload(input) }, TEMPLATE_API),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: TEMPLATES_KEY }),
  });
};

export const useDeleteTemplate = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (name: string) => post<AdhocTemplate[]>("delete_template", { name }, TEMPLATE_API),
    onSuccess: (data) => queryClient.setQueryData(TEMPLATES_KEY, data),
  });
};

// ---------------------------------------------------------------------------
// Signatures
// ---------------------------------------------------------------------------

const SIGNATURE_API = "jh_digitrack.api.adhoc_signature";
const MY_SIGNATURE_KEY = [ROOT, "my-signature"];

export const useMySignature = () =>
  useQuery({
    queryKey: MY_SIGNATURE_KEY,
    queryFn: async () => (await get<{ signature: string | null }>("get_my_signature", undefined, SIGNATURE_API)).signature,
    staleTime: 5 * 60_000,
  });

export const useSaveMySignature = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (signature: string) =>
      (await post<{ signature: string }>("save_my_signature", { signature }, SIGNATURE_API)).signature,
    onSuccess: (signature) => queryClient.setQueryData(MY_SIGNATURE_KEY, signature),
  });
};

/** The attachment's bytes, for the in-page PDF viewer. */
/** The attachment's bytes, or (view_pdf) a Word or Excel file converted to PDF. */
async function fetchAttachmentBytes(name: string, file: string, method: "download_attachment" | "view_pdf") {
  const res = await fetch(`/api/method/${FILES_API}.${method}?${new URLSearchParams({ name, file })}`, {
    credentials: "include",
  });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new Error(serverMessage(body) || "Could not open the file.");
  }
  return new Uint8Array(await res.arrayBuffer());
}

/** Kept outside ROOT: a file never changes, so changes to the request must not fetch it again. */
export const useAttachmentBytes = (name: string, file: string, { enabled = true, asPdf = false } = {}) =>
  useQuery({
    queryKey: ["adhoc-file", name, file, asPdf],
    queryFn: () => fetchAttachmentBytes(name, file, asPdf ? "view_pdf" : "download_attachment"),
    enabled,
    staleTime: Infinity,
    retry: false,
  });

export const downloadSignedCopy = (name: string, file: AdhocAttachment) =>
  downloadFile(
    `/api/method/${SIGNATURE_API}.download_signed_copy?${new URLSearchParams({ name, file: file.name })}`,
    file.file_name.replace(/\.[^.]+$/, "") + " - signed.pdf",
    "Could not create the signed copy.",
  );
