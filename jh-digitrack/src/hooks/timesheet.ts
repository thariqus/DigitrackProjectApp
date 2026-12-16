import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import frappe from "@/utils/frappe-client";
import type { LeaveChange, TeamTimesheet, Timesheet, TimesheetChange } from "@/types/timesheet";
import { downloadFile } from "@/utils/download-file";

const API = "jh_digitrack.api.timesheet";

export const timesheetKey = (month: string) => ["timesheet", month];

export const useMyTimesheet = (month: string) =>
  useQuery({
    queryKey: timesheetKey(month),
    queryFn: async () => {
      const res = await frappe.api.get<{ message: Timesheet }>(`${API}.get_my_timesheet`, { month });
      return res.message;
    },
    // Unsaved edits live in component state; don't refetch underneath them.
    refetchOnWindowFocus: false,
  });

export const useSaveTimesheet = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      month,
      entries,
      leaves,
    }: {
      month: string;
      entries: TimesheetChange[];
      leaves: LeaveChange[];
    }) => {
      const res = await frappe.api.post<{ message: Timesheet }>(`${API}.save_my_timesheet`, {
        month,
        entries: JSON.stringify(entries),
        leaves: JSON.stringify(leaves),
      });
      return res.message;
    },
    onSuccess: (data) => queryClient.setQueryData(timesheetKey(data.month), data),
  });
};

/** Admin Team view: every employee's hours on the projects the user administers. */
export const useTeamTimesheet = (month: string, projectId: string | null, enabled = true) =>
  useQuery({
    queryKey: ["timesheet-team", month, projectId],
    queryFn: async () => {
      const res = await frappe.api.get<{ message: TeamTimesheet }>(`${API}.get_team_timesheet`, {
        month,
        ...(projectId ? { project_id: projectId } : {}),
      });
      return res.message;
    },
    enabled,
  });

/** Downloads the admin Excel; errors come back as JSON with Frappe's server messages. */
export function downloadTimesheet(month: string, projectId?: string) {
  const params = new URLSearchParams({ month });
  if (projectId) params.set("project_id", projectId);
  return downloadFile(
    `/api/method/${API}.download_timesheet?${params}`,
    `Timesheet_${month}.xlsx`,
    "Could not download the timesheet.",
  );
}
