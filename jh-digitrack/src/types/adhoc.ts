export type RequestStatus = "Pending" | "Approved" | "Rejected" | "Cancelled";
export type ApproverStatus = "Waiting" | "Pending" | "Approved" | "Rejected";

export interface AdhocListRow {
  name: string;
  subject: string;
  status: RequestStatus;
  requester: string;
  requester_name: string;
  requested_on: string;
  has_amount: 0 | 1;
  amount: number;
  currency: string | null;
  current_level: number;
  total_levels: number;
  /** People in the current level, and how many of them approved. */
  level_size: number;
  level_approved: number;
  round: number;
  // Participation rows only: my place in the chain.
  my_level?: number;
  /** "Reassigned" when I handed my step to someone else. */
  my_status?: ApproverStatus | "Reassigned";
  on_behalf_of?: string;
}

export interface AdhocApprover {
  name: string;
  level: number;
  /** Optional, the same for everyone in the level. */
  level_name: string | null;
  approver: string;
  approver_name: string;
  status: ApproverStatus;
  /** Login of the approver; not mine when I act for them. */
  approver_user: string;
  /** Requester only: why this person cannot act now, e.g. they lost their DigiSign access. */
  problem: string | null;
  /** When the request reached this approver. */
  received_on: string | null;
  /** 1 when the requester asked this approver to sign. */
  sign_required: 0 | 1;
  action_on: string | null;
  action_by: string | null;
  remarks: string | null;
  /** PNG data URL of the signature given when approving; null too while someone else in my level may not be seen yet. */
  signature: string | null;
  signed_on: string | null;
  /** JSON: SignaturePlacement[] and PageComment[]. */
  signature_placements: string | null;
  signature_comments: string | null;
  /** Who had this step before it was reassigned. */
  reassigned_from: string | null;
  /** The requester, or the approver who added this person and has not decided yet. */
  can_remove: boolean;
}

export interface AdhocLog {
  name: string;
  action: string;
  round: number;
  level: number;
  actor_name: string;
  actor_employee: string;
  on_behalf_of: string;
  action_on: string;
  remarks: string | null;
}

export interface AdhocRequest extends Omit<AdhocListRow, "total_levels" | "level_size" | "level_approved"> {
  description: string;
  signature_required: 0 | 1;
  /** Email every approver once the whole request is approved. */
  notify_approvers: 0 | 1;
  approvers: AdhocApprover[];
  logs: AdhocLog[];
  attachments: AdhocAttachment[];
  can_attach: boolean;
  is_requester: boolean;
  can_act: boolean;
  /** The approver row I would act on now. */
  my_turn: string | null;
  can_add_approvers: boolean;
  can_set_must_sign: boolean;
  can_resubmit: boolean;
  can_cancel: boolean;
}

export interface EmployeeOption {
  name: string;
  full_name: string;
  designation_name?: string | null;
  department_name?: string | null;
  email?: string | null;
}

export interface OrderedApprover {
  employee: string;
  full_name: string;
  rank: number | null;
  reports_to: string[];
}

export interface RequestInput {
  subject: string;
  description: string;
  has_amount: boolean;
  amount: number | null;
  currency: string;
  levels: LevelInput[];
}

/** People asked at the same time; levels run one after another. */
export interface LevelInput {
  name: string;
  approvers: { employee: string; sign: boolean }[];
}

/** A request to send, with its files already uploaded (File names). */
export interface RequestSubmission extends RequestInput {
  files: string[];
  /** Email every approver once the whole request is approved. */
  notifyApprovers: boolean;
  /** Resubmitting only: attached files to leave out of the new round. */
  removedFiles?: string[];
}

export type ParticipationScope = "pending" | "all";

export interface AdhocAttachment {
  name: string;
  file_name: string;
  file_size: number;
  uploaded_by: string;
  creation: string;
  can_remove: boolean;
  is_pdf: boolean;
  /** Pages it can be previewed and signed on: PDF, Word, Excel, PNG and JPEG files (0 for other files). */
  pages: number;
  /** Approvers who signed this file, in level order. */
  signed_by: string[];
}

/** Where a signature goes on a PDF page, as fractions of the page shown (top-left origin). */
export interface SignaturePlacement {
  id: string;
  file: string;
  page: number;
  x: number;
  y: number;
  w: number;
  h: number;
}

/** A comment on a PDF page; its height follows the text. */
export interface PageComment {
  id: string;
  file: string;
  page: number;
  x: number;
  y: number;
  w: number;
  text: string;
}

export interface AdhocTemplate {
  name: string;
  template_name: string;
  subject: string;
  description: string;
  has_amount: 0 | 1;
  amount: number;
  currency: string | null;
  signature_required: 0 | 1;
  levels: { name: string; approvers: { employee: string; full_name: string; sign: boolean }[] }[];
  /** Approvers who left or lost access; dropped from the template when it is used. */
  inactive_approvers: string[];
}
