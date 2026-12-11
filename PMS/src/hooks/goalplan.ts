import { useQuery } from "@tanstack/react-query";
import frappeClient from "@/utils/frappe-client";
import { setAchievementCap } from "@/components/goalplan/ytd";

export type GoalStatus = "Draft" | "Pending Approval" | "Rejected" | "Approved" | "Not Started";

// Same choices as the existing PMS goals. Text has no target: the manager rates it in each quarter.
export type Uom = "" | "Percentage" | "Number" | "Text" | null;

export interface PlanPerspective {
  perspective: string;
  weightage: number;
  weighted_score?: number;
}

export interface PlanGoal {
  name?: string;
  perspective: string;
  goal: string;
  description?: string;
  measure?: string;
  uom?: Uom;
  direction: "U" | "D";
  weightage: number;
  added_in?: string | null; // quarter the goal was added in; empty for goals in the approved plan
  yearly_target: number;
  q1_target: number;
  q2_target: number;
  q3_target: number;
  q4_target: number;
  ytd_target?: number; // target of the approved quarters
  actual_to_date?: number;
  achievement_pct?: number; // year to date
  weighted_score?: number;
  quarter_actuals?: Record<string, number>;
}

export interface QuarterInfo {
  quarter: string;
  name: string | null;
  status: GoalStatus;
  quarter_score: number | null;
  items?: QuarterItem[]; // only for an approved quarter
}

export interface GoalPlan {
  name: string;
  status: GoalStatus;
  docstatus: number;
  editable: boolean;
  planning_closed?: boolean;
  employee_name: string;
  manager_name?: string;
  total_weightage: number;
  yearly_score: number;
  employee_comment?: string;
  manager_comment?: string;
  approved_by_name?: string | null;
  weightage_revised_on?: string | null; // an admin changed the approved weightage
  weightage_revision_note?: string | null;
  perspectives: PlanPerspective[];
  goals: PlanGoal[];
}

export interface MyPlanResponse {
  year: string;
  years: string[];
  planning_open: boolean;
  open_quarter?: string;
  can_add_perspective: boolean;
  perspective_options: string[];
  plan: GoalPlan | null;
  quarters: QuarterInfo[];
  periods?: Record<string, QuarterPeriod>; // quarters HR has opened, from the PMS Settings period table
  max_pct?: number; // Max value in PMS Settings: the cap on achievement %
}

export interface QuarterPeriod {
  from: string; // YYYY-MM-DD
  to: string;
}

const API = "jh_digitrack.api";

export function useMyGoalPlan(year?: string, enabled = true) {
  return useQuery({
    queryKey: ["my-goal-plan", year],
    enabled,
    queryFn: async () => {
      const res = await frappeClient.api.get(`${API}.my_goals.get_my_plan`, year ? { year } : {});
      setAchievementCap(res.message?.max_pct);
      return res.message as MyPlanResponse;
    },
  });
}

export async function saveMyPlan(args: {
  year: string;
  goals: PlanGoal[];
  employee_comment: string;
}) {
  const res = await frappeClient.api.post(`${API}.my_goals.save_my_plan`, args);
  if (!res) throw new Error("Save failed");
  return res.message as string;
}

export async function addPerspective(name: string) {
  const res = await frappeClient.api.post(`${API}.goal_perspectives.add_perspective`, { perspective_name: name });
  if (!res) throw new Error("Add perspective failed");
  return res.message as string;
}

// The API client shows server errors itself and then resolves with nothing,
// so an empty response means the call failed.
export async function sendPlanForApproval(name: string) {
  const res = await frappeClient.api.post(`${API}.goal_plan.send_for_approval`, { doctype: "JH Goal Plan", name });
  if (!res) throw new Error("Send for approval failed");
  return res.message as GoalStatus;
}

export interface QuarterItem {
  name?: string; // saved rows only
  plan_item?: string | null; // empty = goal added in this quarter
  added_in?: string | null;
  perspective: string;
  goal: string;
  description?: string;
  measure?: string;
  uom?: Uom;
  direction: "U" | "D";
  weightage: number;
  yearly_target?: number;
  target: number;
  actual: number | null; // null until the employee enters it
  achievement_pct?: number;
  weighted_score?: number;
  ytd_target?: number;
  ytd_actual?: number;
  ytd_pct?: number;
  earlier_targets?: number[]; // approved quarters before this one
  earlier_actuals?: number[];
}

export interface MyQuarterResponse {
  year: string;
  quarter: string;
  period?: QuarterPeriod | null;
  max_pct?: number;
  is_open: boolean;
  plan_approved: boolean;
  previous_approved?: boolean; // the quarter before this one
  manager_name?: string;
  name?: string | null;
  status?: GoalStatus;
  editable?: boolean;
  perspectives?: PlanPerspective[];
  items?: QuarterItem[];
  quarter_score?: number | null;
  ytd_score?: number | null;
  employee_comment?: string;
  manager_comment?: string;
}

export function useMyQuarter(quarter: string, year?: string) {
  return useQuery({
    queryKey: ["my-goal-quarter", quarter, year],
    queryFn: async () => {
      const res = await frappeClient.api.get(`${API}.my_goals.get_my_quarter`, { quarter, ...(year ? { year } : {}) });
      setAchievementCap(res.message?.max_pct);
      return res.message as MyQuarterResponse;
    },
  });
}

export async function saveMyQuarter(args: { year: string; quarter: string; items: QuarterItem[]; employee_comment: string }) {
  const res = await frappeClient.api.post(`${API}.my_goals.save_my_quarter`, args);
  if (!res) throw new Error("Save failed");
  return res.message as string;
}

export async function sendQuarterForApproval(name: string) {
  const res = await frappeClient.api.post(`${API}.goal_plan.send_for_approval`, { doctype: "JH Goal Quarterly Review", name });
  if (!res) throw new Error("Send for approval failed");
  return res.message as GoalStatus;
}

export type HistoryKind = "drafted" | "saved" | "sent" | "rejected" | "approved";

export interface HistoryEvent {
  scope: string; // "Yearly" or the quarter
  kind: HistoryKind;
  at: string;
  by: string;
  comment?: string | null;
  comment_by?: "employee" | "manager" | null;
}

export function useGoalHistory(doctype: "JH Goal Plan" | "JH Goal Quarterly Review", name?: string | null, enabled = true) {
  return useQuery({
    queryKey: ["goal-history", doctype, name],
    enabled: Boolean(name) && enabled,
    queryFn: async () => {
      const res = await frappeClient.api.get(`${API}.goal_history.get_history`, { doctype, name });
      return (res?.message ?? []) as HistoryEvent[];
    },
  });
}

// ---- Reporting manager: Goal Approvals ----

export interface TeamMember {
  employee: string;
  employee_name: string;
  designation?: string;
  plan: string | null;
  status: GoalStatus;
  quarters: Record<string, GoalStatus>;
  last_action: string | null;
  needs_review: boolean;
  unseen: boolean; // sent since the manager last opened the preview
}

export function useTeamGoals(year?: string) {
  return useQuery({
    queryKey: ["team-goals", year],
    // New requests show up without reloading the page.
    refetchInterval: 30_000,
    queryFn: async () => {
      const res = await frappeClient.api.get(`${API}.team_goals.get_team`, year ? { year } : {});
      return res.message as { year: string; years: string[]; members: TeamMember[] };
    },
  });
}

export function useMemberPlan(employee: string, year?: string) {
  return useQuery({
    queryKey: ["member-plan", employee, year],
    queryFn: async () => {
      const res = await frappeClient.api.get(`${API}.team_goals.get_member_plan`, { employee, ...(year ? { year } : {}) });
      setAchievementCap(res.message?.max_pct);
      return res.message as MyPlanResponse & { employee_name: string };
    },
  });
}

export function useMemberQuarter(employee: string, quarter: string | null, year?: string) {
  return useQuery({
    queryKey: ["member-quarter", employee, quarter, year],
    enabled: Boolean(quarter),
    queryFn: async () => {
      const res = await frappeClient.api.get(`${API}.team_goals.get_member_quarter`, { employee, quarter, ...(year ? { year } : {}) });
      setAchievementCap(res.message?.max_pct);
      return res.message as MyQuarterResponse;
    },
  });
}

export interface GoalPreviewResponse {
  employee_code: string;
  employee_name: string;
  year: string;
  plan: MyPlanResponse;
  quarters: Record<string, MyQuarterResponse>; // empty when there is no goal plan
}

// Read-only goals of one employee's year, for the Yearly Submission reviewers (manager, skip level, HR).
export function useGoalPreview(employeeCode: string | null, year?: string) {
  return useQuery({
    queryKey: ["goal-preview", employeeCode, year],
    enabled: Boolean(employeeCode && year),
    queryFn: async () => {
      const res = await frappeClient.api.get(`${API}.goal_preview.get_goal_preview`, { employee_code: employeeCode, year });
      setAchievementCap(res.message?.plan?.max_pct);
      return res.message as GoalPreviewResponse;
    },
  });
}

type GoalDoctype = "JH Goal Plan" | "JH Goal Quarterly Review";

export async function approveGoal(doctype: GoalDoctype, name: string, comment: string, textRatings: Record<string, string> = {}) {
  const res = await frappeClient.api.post(`${API}.goal_plan.approve`, { doctype, name, comment, text_ratings: textRatings });
  if (!res) throw new Error("Approve failed");
  return res.message as GoalStatus;
}

export async function rejectGoal(doctype: GoalDoctype, name: string, comment: string) {
  const res = await frappeClient.api.post(`${API}.goal_plan.return_for_changes`, { doctype, name, comment });
  if (!res) throw new Error("Reject failed");
  return res.message as GoalStatus;
}

export async function markSeen(employee: string) {
  await frappeClient.api.post(`${API}.team_goals.mark_seen`, { employee });
}
