import { useQuery } from "@tanstack/react-query";
import frappeClient from "@/utils/frappe-client";

export type GoalStatus = "Draft" | "Pending Approval" | "Rejected" | "Approved" | "Not Started";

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
  direction: "U" | "D";
  weightage: number;
  added_in?: string | null; // quarter the goal was added in; empty for goals in the approved plan
  yearly_target: number;
  q1_target: number;
  q2_target: number;
  q3_target: number;
  q4_target: number;
  actual_to_date?: number;
  achievement_pct?: number;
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
  employee_name: string;
  manager_name?: string;
  total_weightage: number;
  yearly_score: number;
  employee_comment?: string;
  manager_comment?: string;
  perspectives: PlanPerspective[];
  goals: PlanGoal[];
}

export interface MyPlanResponse {
  year: string;
  years: string[];
  planning_open: boolean;
  open_quarter?: string;
  perspective_options: string[];
  plan: GoalPlan | null;
  quarters: QuarterInfo[];
}

const API = "jh_digitrack.api";

export function useMyGoalPlan(year?: string, enabled = true) {
  return useQuery({
    queryKey: ["my-goal-plan", year],
    enabled,
    queryFn: async () => {
      const res = await frappeClient.api.get(`${API}.my_goals.get_my_plan`, year ? { year } : {});
      return res.message as MyPlanResponse;
    },
  });
}

export async function saveMyPlan(args: {
  year: string;
  perspectives: PlanPerspective[];
  goals: PlanGoal[];
  employee_comment: string;
}) {
  const res = await frappeClient.api.post(`${API}.my_goals.save_my_plan`, args);
  if (!res) throw new Error("Save failed");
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
  plan_item?: string | null; // empty = goal added in this quarter
  added_in?: string | null;
  perspective: string;
  goal: string;
  description?: string;
  measure?: string;
  direction: "U" | "D";
  weightage: number;
  yearly_target?: number;
  target: number;
  actual: number;
  achievement_pct?: number;
  weighted_score?: number;
}

export interface MyQuarterResponse {
  year: string;
  quarter: string;
  is_open: boolean;
  plan_approved: boolean;
  manager_name?: string;
  name?: string | null;
  status?: GoalStatus;
  editable?: boolean;
  perspectives?: PlanPerspective[];
  items?: QuarterItem[];
  quarter_score?: number | null;
  employee_comment?: string;
  manager_comment?: string;
}

export function useMyQuarter(quarter: string) {
  return useQuery({
    queryKey: ["my-goal-quarter", quarter],
    queryFn: async () => {
      const res = await frappeClient.api.get(`${API}.my_goals.get_my_quarter`, { quarter });
      return res.message as MyQuarterResponse;
    },
  });
}

export async function saveMyQuarter(args: { quarter: string; items: QuarterItem[]; employee_comment: string }) {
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
