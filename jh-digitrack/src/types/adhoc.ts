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
  round: number;
  // Participation rows only: my place in the chain.
  my_level?: number;
  my_status?: ApproverStatus;
  on_behalf_of?: string;
}

export interface AdhocApprover {
  name: string;
  level: number;
  approver: string;
  approver_name: string;
  status: ApproverStatus;
  /** When the request reached this approver. */
  received_on: string | null;
  action_on: string | null;
  action_by: string | null;
  remarks: string | null;
  /** Hops to the top of the reporting chain (0 = top); null when not in the hierarchy. */
  rank: number | null;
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

export interface AdhocRequest extends Omit<AdhocListRow, "total_levels"> {
  description: string;
  sort_by_hierarchy: 0 | 1;
  approvers: AdhocApprover[];
  logs: AdhocLog[];
  attachments: AdhocAttachment[];
  can_attach: boolean;
  is_requester: boolean;
  can_act: boolean;
  can_add_approvers: boolean;
  can_remove_approvers: boolean;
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
  approvers: string[];
  sort_by_hierarchy: boolean;
}

export type ParticipationScope = "pending" | "all";

export interface AdhocAttachment {
  name: string;
  file_name: string;
  file_size: number;
  uploaded_by: string;
  creation: string;
  can_remove: boolean;
}

export interface AdhocTemplate {
  name: string;
  template_name: string;
  subject: string;
  description: string;
  has_amount: 0 | 1;
  amount: number;
  currency: string | null;
  sort_by_hierarchy: 0 | 1;
  approvers: { employee: string; full_name: string }[];
  /** Approvers who left; dropped from the template when it is used. */
  inactive_approvers: string[];
}
