/** Shapes returned by `jh_digitrack.api.timesheet`. */

/** A full day of leave on a working day, marked by the employee. */
export type LeaveType = "Leave";

export interface TimesheetDay {
  /** YYYY-MM-DD */
  date: string;
  day: number;
  /** e.g. "1-Nov" */
  label: string;
  /** e.g. "Sun" */
  weekday: string;
  /** Weekly off (Sunday, 1st/3rd Saturday): shaded, never missing; hours still allowed. */
  off_day: boolean;
  /** Public holiday name (JH Timesheet Holiday), or null. Shaded red; hours still allowed. */
  holiday: string | null;
  editable: boolean;
}

export interface TimesheetRow {
  /** JH Timesheet Assignment name */
  assignment: string;
  project_id: string;
  project_name: string;
  project_description: string;
  is_admin: 0 | 1;
  /** False once the employee is off the project's Participant List: the row is read only. */
  active: boolean;
  /** { "YYYY-MM-DD": hours } */
  hours: Record<string, number>;
  total: number;
}

export interface TimesheetProject {
  project_id: string;
  project_name: string;
}

export interface Timesheet {
  employee: { emp_id: string; employee_name: string } | null;
  /** YYYY-MM */
  month: string;
  month_label: string;
  today: string;
  is_current_month: boolean;
  edit_grace_day: number;
  max_hours_per_day: number;
  days: TimesheetDay[];
  rows: TimesheetRow[];
  /** { "YYYY-MM-DD": "Leave" } */
  leaves: Record<string, LeaveType>;
  leave_types: LeaveType[];
  downloadable_projects: TimesheetProject[];
}

export interface TimesheetChange {
  assignment: string;
  date: string;
  /** Empty string clears the cell. */
  hours: number | "";
}

export interface LeaveChange {
  date: string;
  /** Empty string clears the day off. */
  leave_type: LeaveType | "";
}

/** One employee on one project in the admin Team view (read only). */
export interface TeamTimesheetRow {
  assignment: string;
  emp_id: string;
  employee_name: string;
  project_id: string;
  project_name: string;
  project_description: string;
  hours: Record<string, number>;
  total: number;
  /** Past working days (before today) with no hours on any of the employee's projects (YYYY-MM-DD). */
  missing_days: string[];
  /** The employee's leave days: { "YYYY-MM-DD": "Leave" } */
  leaves: Record<string, LeaveType>;
}

export interface TeamTimesheet {
  month: string;
  month_label: string;
  today: string;
  is_current_month: boolean;
  days: TimesheetDay[];
  /** Projects the user administers. */
  projects: TimesheetProject[];
  /** The project filter applied, or null for all of them. */
  project_id: string | null;
  rows: TeamTimesheetRow[];
  summary: { employees: number; total_hours: number; employees_with_missing_days: number };
}
