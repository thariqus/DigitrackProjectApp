import type { ReactNode } from "react";

import { useMediaQuery } from "@/hooks/media";
import { cn } from "@/lib/utils";
import type { TimesheetDay } from "@/types/timesheet";

import { formatHours } from "./utils";

/** px; day columns never get narrower than this. Below it the grid scrolls sideways. */
const MIN_DAY_WIDTH = 36;

export interface FrozenColumn<R> {
  key: string;
  header: ReactNode;
  /** px; also used to compute each column's sticky `left` offset. */
  width: number;
  /** px on phones, where only the first column stays frozen (defaults to `width`). */
  mobileWidth?: number;
  align?: "left" | "right";
  cell: (row: R) => ReactNode;
  footer?: ReactNode;
}

interface HoursGridProps<R> {
  days: TimesheetDay[];
  today: string;
  rows: R[];
  rowKey: (row: R) => string;
  /** Columns frozen on the left; the days scroll horizontally beside them. */
  columns: FrozenColumn<R>[];
  renderCell: (row: R, day: TimesheetDay) => ReactNode;
  cellClassName?: (row: R, day: TimesheetDay) => string | false | undefined;
  cellTitle?: (row: R, day: TimesheetDay) => string | undefined;
  dayTotals: Record<string, number>;
  /** Red-flag a day total above this (only meaningful for one employee's sheet). */
  maxPerDay?: number;
  /** Draws a stronger line above a row, e.g. where a new employee starts. */
  isGroupStart?: (row: R, index: number) => boolean;
  /** An extra per-day row after the data rows (e.g. the employee's "Day off" picker). */
  dayRow?: DayRow;
}

export interface DayRow {
  label: ReactNode;
  renderCell: (day: TimesheetDay) => ReactNode;
  cellClassName?: (day: TimesheetDay) => string | false | undefined;
}

/** Month grid of hours: frozen columns on the left, one scrolling column per day, a totals row. */
export function HoursGrid<R>({
  days,
  today,
  rows,
  rowKey,
  columns: allColumns,
  renderCell,
  cellClassName,
  cellTitle,
  dayTotals,
  maxPerDay,
  isGroupStart,
  dayRow,
}: HoursGridProps<R>) {
  // On a phone the frozen columns would fill the screen, so only the first one stays frozen there.
  const isWide = useMediaQuery("(min-width: 768px)");
  const columns = isWide ? allColumns : allColumns.map((col) => ({ ...col, width: col.mobileWidth ?? col.width }));
  const frozenCount = isWide ? columns.length : 1;
  const isFrozen = (i: number) => i < frozenCount;
  const offsets = columns.reduce<number[]>(
    (acc, _col, i) => [...acc, i === 0 ? 0 : acc[i - 1] + columns[i - 1].width],
    [],
  );
  const frozenStyle = (i: number) => ({
    left: isFrozen(i) ? offsets[i] : undefined,
    width: columns[i].width,
    minWidth: columns[i].width,
  });
  const lastFrozen = frozenCount - 1;
  const edgeShadow = "shadow-[inset_-2px_0_0_0_var(--color-slate-300)]";
  const align = (col: FrozenColumn<R>) => (col.align === "right" ? "text-right" : "text-left");

  const holidays = days.filter((d) => d.holiday);
  // The table fills the page: day columns share the width left after the frozen columns.
  const tableMinWidth = columns.reduce((sum, col) => sum + col.width, 0) + days.length * MIN_DAY_WIDTH;

  return (
    <div className="space-y-2">
      <div className="max-h-[calc(100vh-300px)] min-h-[240px] overflow-auto rounded-lg border">
        <table
          className="w-full table-fixed border-separate border-spacing-0 text-sm"
          style={{ minWidth: tableMinWidth }}
        >
          <thead>
            <tr>
              {columns.map((col, i) => (
                <th
                  key={col.key}
                  style={frozenStyle(i)}
                  className={cn(
                    "sticky top-0 border-b bg-slate-100 px-3 py-2 font-semibold",
                    // Columns that scroll (phones) must pass under the frozen one.
                    isFrozen(i) ? "z-40" : "z-30",
                    align(col),
                    i === lastFrozen && edgeShadow,
                  )}
                >
                  {col.header}
                </th>
              ))}
              {days.map((d) => (
                <th
                  key={d.date}
                  title={d.holiday ?? (d.off_day ? "Weekly off" : undefined)}
                  className={cn(
                    "sticky top-0 z-30 border-b border-l border-slate-200 bg-slate-100 px-0.5 py-1.5 text-center align-bottom font-medium",
                    d.off_day && "bg-slate-300 text-slate-700",
                    d.holiday && "bg-red-200 text-red-800",
                    d.date === today && "bg-blue-100 text-blue-800",
                  )}
                >
                  <div className="flex flex-col items-center gap-1">
                    {/* Date reads bottom-to-top so the day columns can stay narrow. */}
                    <span className="rotate-180 whitespace-nowrap leading-tight [writing-mode:vertical-rl]">
                      {d.label}
                    </span>
                    <span className="text-[11px] font-normal text-muted-foreground">{d.weekday}</span>
                  </div>
                </th>
              ))}
            </tr>
          </thead>

          <tbody>
            {rows.map((row, index) => {
              const groupLine = index > 0 && isGroupStart?.(row, index) && "border-t-2 border-t-slate-300";
              return (
                <tr key={rowKey(row)} className="group">
                  {columns.map((col, i) => (
                    <td
                      key={col.key}
                      style={frozenStyle(i)}
                      className={cn(
                        "border-b bg-white px-3 py-2 align-top group-hover:bg-slate-50",
                        isFrozen(i) && "sticky z-20",
                        align(col),
                        i === lastFrozen && edgeShadow,
                        groupLine,
                      )}
                    >
                      {col.cell(row)}
                    </td>
                  ))}
                  {days.map((d) => (
                    <td
                      key={d.date}
                      title={cellTitle?.(row, d) ?? d.holiday ?? undefined}
                      className={cn(
                        "relative border-b border-l border-slate-200 p-0 text-center align-middle",
                        d.off_day && "bg-slate-200",
                        d.holiday && "bg-red-100",
                        d.date === today && "bg-blue-50",
                        cellClassName?.(row, d),
                        groupLine,
                      )}
                    >
                      {renderCell(row, d)}
                    </td>
                  ))}
                </tr>
              );
            })}
            {dayRow && (
              <tr>
                {columns.map((col, i) => (
                  <td
                    key={col.key}
                    style={frozenStyle(i)}
                    className={cn(
                      "border-b border-t-2 border-t-slate-300 bg-slate-50 px-3 py-2 align-middle text-sm font-medium",
                      isFrozen(i) && "sticky z-20",
                      i === lastFrozen && edgeShadow,
                    )}
                  >
                    {i === 0 ? dayRow.label : null}
                  </td>
                ))}
                {days.map((d) => (
                  <td
                    key={d.date}
                    className={cn(
                      "relative border-b border-l border-t-2 border-slate-200 border-t-slate-300 bg-slate-50 p-0 text-center align-middle",
                      d.off_day && "bg-slate-200",
                      d.holiday && "bg-red-100",
                      dayRow.cellClassName?.(d),
                    )}
                  >
                    {dayRow.renderCell(d)}
                  </td>
                ))}
              </tr>
            )}
          </tbody>

          <tfoot>
            <tr>
              {columns.map((col, i) => (
                <td
                  key={col.key}
                  style={frozenStyle(i)}
                  className={cn(
                    "sticky bottom-0 border-t bg-slate-100 px-3 py-2 font-semibold tabular-nums",
                    isFrozen(i) ? "z-40" : "z-30",
                    align(col),
                    i === lastFrozen && cn(edgeShadow, "font-bold"),
                  )}
                >
                  {col.footer}
                </td>
              ))}
              {days.map((d) => {
                const total = dayTotals[d.date] || 0;
                const over = maxPerDay !== undefined && total > maxPerDay;
                return (
                  <td
                    key={d.date}
                    className={cn(
                      "sticky bottom-0 z-30 border-l border-t border-slate-200 bg-slate-100 px-0.5 py-2 text-center text-[13px] font-semibold tabular-nums",
                      d.off_day && "bg-slate-200",
                      d.holiday && "bg-red-100",
                      // Solid red, so it can't be mistaken for a holiday's light red.
                      over && "bg-red-600 text-white",
                    )}
                    title={over ? `More than ${maxPerDay} hours in a day` : undefined}
                  >
                    {formatHours(total)}
                  </td>
                );
              })}
            </tr>
          </tfoot>
        </table>
      </div>
      {holidays.length > 0 && (
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-3 w-3 rounded-sm border border-red-300 bg-red-100" />
            Public holidays:
          </span>
          {holidays.map((d) => (
            <span key={d.date} className="font-medium text-red-700">
              {d.label} {d.holiday}
            </span>
          ))}
        </p>
      )}
    </div>
  );
}
