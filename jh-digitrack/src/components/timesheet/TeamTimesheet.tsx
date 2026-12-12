import { useMemo, useState } from "react";
import { AlertTriangle, Clock, Download, Loader2, Users } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { downloadTimesheet, useTeamTimesheet } from "@/hooks/timesheet";
import type { TeamTimesheetRow, TimesheetProject } from "@/types/timesheet";
import { errorMessage } from "@/utils/server-message";

import { EmptyState } from "./EmptyState";
import { HoursGrid, type FrozenColumn } from "./HoursGrid";
import { formatHours, LEAVE_CODES } from "./utils";

const ALL = "__all__";

interface TeamTimesheetProps {
  month: string;
  /** Projects the user administers (from their own timesheet), for the filter. */
  projects: TimesheetProject[];
}

/** Admin view: every employee's hours on the projects the user administers. Read only. */
export function TeamTimesheet({ month, projects }: TeamTimesheetProps) {
  const [project, setProject] = useState(ALL);
  const [downloading, setDownloading] = useState(false);
  const projectId = project === ALL ? null : project;
  const { data: team, isLoading, isError, error, isFetching } = useTeamTimesheet(month, projectId);

  const missing = useMemo(() => new Map(team?.rows.map((r) => [r.assignment, new Set(r.missing_days)]) ?? []), [team]);

  const dayTotals = useMemo(() => {
    const totals: Record<string, number> = {};
    team?.rows.forEach((r) => Object.entries(r.hours).forEach(([d, h]) => (totals[d] = (totals[d] || 0) + h)));
    return totals;
  }, [team]);

  const handleDownload = async () => {
    setDownloading(true);
    try {
      await downloadTimesheet(month, projectId ?? undefined);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not download the timesheet.");
    } finally {
      setDownloading(false);
    }
  };

  // Rows come sorted by employee; the first row of each employee carries the badge and a group line.
  const firstOfEmployee = useMemo(
    () =>
      new Set(team?.rows.filter((r, i, rows) => i === 0 || rows[i - 1].emp_id !== r.emp_id).map((r) => r.assignment)),
    [team],
  );
  const isFirstOfEmployee = (row: TeamTimesheetRow) => firstOfEmployee.has(row.assignment);

  const columns: FrozenColumn<TeamTimesheetRow>[] = [
    {
      key: "employee",
      header: "Employee",
      width: 200,
      mobileWidth: 150,
      cell: (row) => {
        const first = isFirstOfEmployee(row);
        return (
          <div className={first ? undefined : "opacity-60"}>
            <div className="font-medium leading-snug">{row.employee_name}</div>
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <span>Emp ID {row.emp_id}</span>
              {first && row.missing_days.length > 0 && (
                <span
                  className="rounded bg-amber-100 px-1.5 py-0.5 text-[11px] font-medium text-amber-800"
                  title="Past working days with no hours on any project"
                >
                  {row.missing_days.length} missing
                </span>
              )}
            </div>
          </div>
        );
      },
      footer: "Daily total",
    },
    {
      key: "project",
      header: "Project",
      width: 180,
      cell: (row) => (
        <div title={row.project_description || undefined}>
          <div className="text-xs text-muted-foreground">{row.project_id}</div>
          <div className="leading-snug">{row.project_name}</div>
        </div>
      ),
    },
    {
      key: "total",
      header: "Total",
      width: 60,
      align: "right",
      cell: (row) => <span className="font-semibold tabular-nums">{formatHours(row.total)}</span>,
      footer: formatHours(team?.summary.total_hours),
    },
  ];

  return (
    <div className="space-y-3">
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div className="flex flex-wrap items-center gap-3">
          <Select value={project} onValueChange={setProject}>
            <SelectTrigger className="w-[280px]" aria-label="Project">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>
                {projects.length > 1 ? `All my projects (${projects.length})` : "All my projects"}
              </SelectItem>
              {projects.map((p) => (
                <SelectItem key={p.project_id} value={p.project_id}>
                  {p.project_id} · {p.project_name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          {team && (
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span className="inline-flex items-center gap-1.5 rounded-md bg-slate-100 px-2.5 py-1">
                <Users className="h-4 w-4 text-slate-500" />
                {team.summary.employees} employee{team.summary.employees === 1 ? "" : "s"}
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-md bg-slate-100 px-2.5 py-1">
                <Clock className="h-4 w-4 text-slate-500" />
                {formatHours(team.summary.total_hours) || 0} h logged
              </span>
              {team.summary.employees_with_missing_days > 0 && (
                <span className="inline-flex items-center gap-1.5 rounded-md bg-amber-100 px-2.5 py-1 text-amber-800">
                  <AlertTriangle className="h-4 w-4" />
                  {team.summary.employees_with_missing_days} with missing days
                </span>
              )}
              {isFetching && !isLoading && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />}
            </div>
          )}
        </div>

        <Button variant="outline" onClick={handleDownload} disabled={downloading || !team?.rows.length}>
          {downloading ? <Loader2 className="animate-spin" /> : <Download />}
          Download Excel
        </Button>
      </div>

      <p className="text-xs text-muted-foreground">
        Read only.{" "}
        <span className="mx-1 inline-block h-3 w-3 rounded-sm border border-amber-300 bg-amber-100 align-middle" />
        marks a past working day with no hours on any of the employee's projects and no day off.{" "}
        <b className="text-sky-700">L</b> = leave, as marked by the employee. Grey columns are weekly offs (Sundays, 1st
        and 3rd Saturdays) and red columns are public holidays; hours on them are optional.
      </p>

      {isLoading ? (
        <Skeleton className="h-[320px] w-full" />
      ) : isError || !team ? (
        <EmptyState
          title="Could not load the team timesheet"
          text={errorMessage(error, "Please refresh the page or try again later.")}
        />
      ) : team.rows.length === 0 ? (
        <EmptyState title="No employees" text="No employees are assigned to this project yet." />
      ) : (
        <HoursGrid
          days={team.days}
          today={team.today}
          rows={team.rows}
          rowKey={(row) => row.assignment}
          columns={columns}
          dayTotals={dayTotals}
          isGroupStart={isFirstOfEmployee}
          cellClassName={(row, d) =>
            row.leaves[d.date] && !row.hours[d.date]
              ? "bg-sky-50"
              : d.date > team.today
                ? "bg-slate-100/70"
                : missing.get(row.assignment)?.has(d.date) && "bg-amber-100/80"
          }
          cellTitle={(row, d) =>
            row.leaves[d.date] ??
            (missing.get(row.assignment)?.has(d.date) ? "No hours logged on any project" : undefined)
          }
          renderCell={(row, d) => {
            const dayOff = row.leaves[d.date];
            if (dayOff && !row.hours[d.date]) {
              return (
                <span className="block h-8 text-xs font-semibold leading-8 text-sky-700">{LEAVE_CODES[dayOff]}</span>
              );
            }
            return (
              <span className="block h-8 text-[13px] leading-8 tabular-nums">{formatHours(row.hours[d.date])}</span>
            );
          }}
        />
      )}
    </div>
  );
}
