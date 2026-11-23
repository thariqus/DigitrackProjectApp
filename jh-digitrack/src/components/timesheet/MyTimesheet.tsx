import { useCallback, useMemo, type Dispatch, type SetStateAction } from "react";
import { Info, Loader2, Lock, Save, Undo2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { useMyTimesheet, useSaveTimesheet } from "@/hooks/timesheet";
import type { LeaveChange, LeaveType, Timesheet, TimesheetChange, TimesheetRow } from "@/types/timesheet";
import { errorMessage } from "@/utils/server-message";

import { EmptyState } from "./EmptyState";
import { HoursGrid, type FrozenColumn } from "./HoursGrid";
import {
  cellKey,
  formatHours,
  isNonWorkingDay,
  LEAVE_CODES,
  LEAVE_ROW,
  ordinal,
  parseHours,
  type CellState,
} from "./utils";

/** Which days are open for editing, in words, for the month on screen. */
function editWindowNote(ts: Timesheet): { locked: boolean; text: string } {
  const grace = ordinal(ts.edit_grace_day);
  if (ts.is_current_month) {
    return {
      locked: false,
      text: `Enter hours up to today; editable until the ${grace} of next month.`,
    };
  }
  if (ts.days.some((d) => d.editable)) {
    return {
      locked: false,
      text: `Last month is open for corrections until the ${grace}.`,
    };
  }
  return { locked: true, text: "This month is locked (view only)." };
}

interface MyTimesheetProps {
  month: string;
  /** Unsaved cell values keyed by `cellKey`; owned by the page so they survive switching tabs. */
  drafts: Record<string, string>;
  setDrafts: Dispatch<SetStateAction<Record<string, string>>>;
}

/** The logged-in employee's own projects, editable within the edit window. */
export function MyTimesheet({ month, drafts, setDrafts }: MyTimesheetProps) {
  const { data: timesheet, isLoading, isError, error } = useMyTimesheet(month);
  const { mutate: save, isPending: isSaving } = useSaveTimesheet();
  const maxPerDay = timesheet?.max_hours_per_day ?? 24;

  const savedValue = useCallback(
    (assignment: string, date: string) => timesheet?.rows.find((r) => r.assignment === assignment)?.hours[date] ?? null,
    [timesheet],
  );

  const cellValue = useCallback(
    (assignment: string, date: string) => {
      const key = cellKey(assignment, date);
      return key in drafts ? drafts[key] : formatHours(savedValue(assignment, date));
    },
    [drafts, savedValue],
  );

  /** The day off on a date: the unsaved pick if any, else the saved one ("" = none). */
  const leaveValue = useCallback(
    (date: string): LeaveType | "" => {
      const key = cellKey(LEAVE_ROW, date);
      return key in drafts ? (drafts[key] as LeaveType | "") : (timesheet?.leaves[date] ?? "");
    },
    [drafts, timesheet],
  );

  // Changed cells and days off, plus any cells that don't parse.
  const { changes, leaveChanges, invalidKeys } = useMemo(() => {
    const changes: TimesheetChange[] = [];
    const leaveChanges: LeaveChange[] = [];
    const invalidKeys = new Set<string>();
    Object.entries(drafts).forEach(([key, raw]) => {
      const [assignment, date] = key.split("|");
      if (assignment === LEAVE_ROW) {
        if (raw !== (timesheet?.leaves[date] ?? "")) leaveChanges.push({ date, leave_type: raw as LeaveType | "" });
        return;
      }
      const hours = parseHours(raw, maxPerDay);
      if (Number.isNaN(hours)) {
        invalidKeys.add(key);
        return;
      }
      if ((hours ?? 0) !== (savedValue(assignment, date) ?? 0)) {
        changes.push({ assignment, date, hours: hours ?? "" });
      }
    });
    return { changes, leaveChanges, invalidKeys };
  }, [drafts, maxPerDay, savedValue, timesheet]);

  const changedKeys = useMemo(() => new Set(changes.map((c) => cellKey(c.assignment, c.date))), [changes]);
  const cellState = (assignment: string, date: string): CellState => {
    const key = cellKey(assignment, date);
    if (invalidKeys.has(key)) return "invalid";
    return changedKeys.has(key) ? "dirty" : "saved";
  };

  const { rowTotals, dayTotals } = useMemo(() => {
    const rowTotals: Record<string, number> = {};
    const dayTotals: Record<string, number> = {};
    timesheet?.rows.forEach((row) => {
      rowTotals[row.assignment] = 0;
      timesheet.days.forEach((d) => {
        const hours = parseHours(cellValue(row.assignment, d.date), maxPerDay);
        const value = hours && !Number.isNaN(hours) ? hours : 0;
        rowTotals[row.assignment] += value;
        dayTotals[d.date] = (dayTotals[d.date] || 0) + value;
      });
    });
    return { rowTotals, dayTotals };
  }, [timesheet, cellValue, maxPerDay]);

  const overLimitDays = Object.values(dayTotals).filter((h) => h > maxPerDay).length;
  const isDirty = Object.keys(drafts).length > 0;
  const changeCount = changes.length + leaveChanges.length;
  const canSave = changeCount > 0 && invalidKeys.size === 0 && overLimitDays === 0 && !isSaving;

  const handleCellChange = (assignment: string, date: string, value: string) => {
    // Ignore keystrokes that can never become valid hours (letters, a 3rd digit, etc.).
    if (value !== "" && !/^\d{0,2}(\.\d{0,2})?$/.test(value)) return;
    setDrafts((prev) => ({ ...prev, [cellKey(assignment, date)]: value }));
  };

  /** Marking a day off clears that day's hours (a day off can't also have hours). */
  const handleLeaveChange = (date: string, leaveType: LeaveType | "") => {
    setDrafts((prev) => {
      const next = { ...prev, [cellKey(LEAVE_ROW, date)]: leaveType };
      if (leaveType) {
        timesheet?.rows.forEach((row) => {
          if (cellValue(row.assignment, date) !== "") next[cellKey(row.assignment, date)] = "";
        });
      }
      return next;
    });
  };

  const handleSave = () => {
    if (!timesheet || !canSave) return;
    save(
      { month: timesheet.month, entries: changes, leaves: leaveChanges },
      {
        onSuccess: () => {
          setDrafts({});
          toast.success("Timesheet saved");
        },
        onError: (error) => toast.error(errorMessage(error, "Could not save the timesheet. Please try again.")),
      },
    );
  };

  if (isLoading) return <Skeleton className="h-[320px] w-full" />;
  if (isError || !timesheet) {
    return (
      <EmptyState
        title="Could not load your timesheet"
        text={errorMessage(error, "Please refresh the page or try again later.")}
      />
    );
  }
  if (!timesheet.employee) {
    return (
      <EmptyState
        title="No employee record"
        text="Your login is not linked to an employee record. Please contact the System Manager."
      />
    );
  }
  if (timesheet.rows.length === 0) {
    return (
      <EmptyState
        title="No projects assigned"
        text="You are not assigned to any project yet. The System Manager assigns projects for the timesheet."
      />
    );
  }

  const note = editWindowNote(timesheet);
  const monthTotal = Object.values(rowTotals).reduce((sum, h) => sum + h, 0);

  const columns: FrozenColumn<TimesheetRow>[] = [
    {
      key: "project",
      header: "Project",
      width: 180,
      mobileWidth: 140,
      cell: (row) => (
        <>
          <div className="text-xs text-muted-foreground">{row.project_id}</div>
          <div className="font-medium leading-snug">{row.project_name}</div>
          {!row.active && (
            <span
              className="mt-0.5 inline-block rounded bg-slate-200 px-1.5 py-0.5 text-[11px] font-medium text-slate-600"
              title="You were removed from this project's Participant List, so these hours are view only."
            >
              Not on project
            </span>
          )}
        </>
      ),
      footer: "Daily total",
    },
    {
      key: "description",
      header: "Description",
      width: 220,
      cell: (row) => (
        <p className="line-clamp-2 text-xs text-muted-foreground" title={row.project_description}>
          {row.project_description || "—"}
        </p>
      ),
    },
    {
      key: "total",
      header: "Total",
      width: 60,
      align: "right",
      cell: (row) => <span className="font-semibold tabular-nums">{formatHours(rowTotals[row.assignment])}</span>,
      footer: formatHours(monthTotal),
    },
  ];

  return (
    <div className="space-y-3">
      <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
        <div
          className={cn(
            "flex flex-1 items-start gap-2 rounded-md border px-3 py-2 text-sm",
            note.locked ? "border-slate-200 bg-slate-50 text-slate-600" : "border-blue-100 bg-blue-50 text-blue-800",
          )}
        >
          {note.locked ? <Lock className="mt-0.5 h-4 w-4 shrink-0" /> : <Info className="mt-0.5 h-4 w-4 shrink-0" />}
          {note.locked ? (
            <span>
              {note.text} Grey = weekly off (Sun, 1st &amp; 3rd Sat), red = holiday, <b>L</b> = leave.
            </span>
          ) : (
            <span>
              {note.text} Use decimals (7.5 = 7 h 30 m), max {maxPerDay} h a day in total. Grey = weekly off (Sun, 1st
              &amp; 3rd Sat), red = holiday; log hours there only if you worked. Took a working day off? Pick <b>L</b>{" "}
              in the Day off row.
            </span>
          )}
        </div>
        {!note.locked && (
          <div className="flex shrink-0 items-center gap-2">
            {isDirty && (
              <Button variant="ghost" onClick={() => setDrafts({})} disabled={isSaving}>
                <Undo2 />
                Discard
              </Button>
            )}
            <Button onClick={handleSave} disabled={!canSave}>
              {isSaving ? <Loader2 className="animate-spin" /> : <Save />}
              Save{changeCount > 0 ? ` (${changeCount})` : ""}
            </Button>
          </div>
        )}
      </div>

      {(invalidKeys.size > 0 || overLimitDays > 0) && (
        <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
          {invalidKeys.size > 0 && <div>Some cells are not valid hours (use a number from 0 to {maxPerDay}).</div>}
          {overLimitDays > 0 && (
            <div>
              {overLimitDays} day{overLimitDays > 1 ? "s have" : " has"} more than {maxPerDay} hours in total.
            </div>
          )}
        </div>
      )}

      <HoursGrid
        days={timesheet.days}
        today={timesheet.today}
        rows={timesheet.rows}
        rowKey={(row) => row.assignment}
        columns={columns}
        dayTotals={dayTotals}
        maxPerDay={maxPerDay}
        cellClassName={(row, d) =>
          leaveValue(d.date) ? "bg-sky-50" : (!d.editable || !row.active) && "bg-slate-100/70"
        }
        dayRow={{
          label: "Day off",
          cellClassName: (d) => leaveValue(d.date) !== "" && "bg-sky-50",
          renderCell: (d) => {
            const dayOff = leaveValue(d.date);
            if (isNonWorkingDay(d)) return null;
            if (!d.editable) {
              return (
                <span className="block h-8 text-xs font-semibold leading-8 text-sky-700" title={dayOff || undefined}>
                  {dayOff ? LEAVE_CODES[dayOff] : ""}
                </span>
              );
            }
            const dirty = cellKey(LEAVE_ROW, d.date) in drafts && dayOff !== (timesheet.leaves[d.date] ?? "");
            return (
              <select
                aria-label={`Day off ${d.label}`}
                title={dayOff || "Not a day off"}
                value={dayOff}
                onChange={(e) => handleLeaveChange(d.date, e.target.value as LeaveType | "")}
                className={cn(
                  "absolute inset-0 h-full w-full cursor-pointer appearance-none rounded-none border-0 bg-transparent px-0 text-center text-xs font-semibold outline-none [text-align-last:center] hover:bg-white",
                  "focus:bg-white focus:ring-2 focus:ring-inset focus:ring-primary/40",
                  dayOff ? "text-sky-700" : "text-slate-400",
                  dirty && "bg-amber-50 ring-1 ring-inset ring-amber-400",
                )}
              >
                <option value="">—</option>
                {timesheet.leave_types.map((type) => (
                  <option key={type} value={type}>
                    {LEAVE_CODES[type]}
                  </option>
                ))}
              </select>
            );
          },
        }}
        renderCell={(row, d) => {
          const value = cellValue(row.assignment, d.date);
          const dayOff = leaveValue(d.date);
          if (dayOff && !value) {
            return (
              <span className="block h-8 text-xs font-semibold leading-8 text-sky-700" title={dayOff}>
                {LEAVE_CODES[dayOff]}
              </span>
            );
          }
          if (!d.editable || !row.active) {
            return (
              <span
                className="block h-8 text-[13px] leading-8 tabular-nums text-slate-500"
                title={
                  !row.active ? "Not on this project any more" : d.date > timesheet.today ? "Future date" : "Locked"
                }
              >
                {value}
              </span>
            );
          }
          const state = cellState(row.assignment, d.date);
          return (
            <input
              aria-label={`${row.project_name} ${d.label}`}
              inputMode="decimal"
              autoComplete="off"
              value={value}
              onChange={(e) => handleCellChange(row.assignment, d.date, e.target.value)}
              className={cn(
                // Fills the whole cell (no gaps), like a spreadsheet; the cell borders are the grid.
                // Covers the whole cell, so the column shading (today, off day, holiday) shows through.
                "absolute inset-0 h-full w-full min-w-0 rounded-none border-0 bg-transparent px-0 text-center text-[13px] tabular-nums outline-none transition-colors",
                "hover:ring-1 hover:ring-inset hover:ring-slate-300 focus:bg-white focus:ring-2 focus:ring-inset focus:ring-primary/40",
                state === "dirty" && "bg-amber-50 ring-1 ring-inset ring-amber-400",
                state === "invalid" && "bg-red-50 text-red-700 ring-1 ring-inset ring-red-500",
              )}
            />
          );
        }}
      />
    </div>
  );
}
