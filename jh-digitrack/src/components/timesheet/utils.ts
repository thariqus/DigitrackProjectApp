import type { LeaveType, TimesheetDay } from "@/types/timesheet";

export type CellState = "saved" | "dirty" | "invalid";

/** Short code shown in the grid and the Excel for each kind of day off. */
export const LEAVE_CODES: Record<LeaveType, string> = { Leave: "L" };

/** Draft key prefix for the "Day off" row (assignment names are hashes, so this can't collide). */
export const LEAVE_ROW = "__leave__";

/** Weekly off or public holiday: no leave needed, never missing, but hours can still be entered. */
export const isNonWorkingDay = (day: TimesheetDay) => day.off_day || !!day.holiday;

/** "2026-11" -> "November 2026" */
export function monthLabel(month: string): string {
  const [year, mon] = month.split("-").map(Number);
  return new Date(year, mon - 1, 1).toLocaleString("en-US", { month: "long", year: "numeric" });
}

export const cellKey =(assignment: string, date: string) => `${assignment}|${date}`;

/** Up to 2 digits, optional decimals (2 places): "8", "7.5", "0.25", ".5". */
const HOURS_PATTERN = /^\d{0,2}(\.\d{0,2})?$/;

/** "" -> null (empty cell); a number within 0..max; anything else -> NaN. */
export function parseHours(raw: string, max: number): number | null {
  const value = raw.trim();
  if (value === "") return null;
  if (value === "." || !HOURS_PATTERN.test(value)) return NaN;
  const hours = Number(value);
  return hours >= 0 && hours <= max ? hours : NaN;
}

/** 8 -> "8", 7.5 -> "7.5", 0 -> "" (blank cell). */
export function formatHours(hours: number | null | undefined): string {
  if (!hours) return "";
  return String(Math.round(hours * 100) / 100);
}

/** "2026-11" -> "2026-12" (delta = +1). */
export function shiftMonth(month: string, delta: number): string {
  const [year, mon] = month.split("-").map(Number);
  const d = new Date(year, mon - 1 + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

export function currentMonth(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

export function ordinal(n: number): string {
  const suffix = n % 10 === 1 && n !== 11 ? "st" : n % 10 === 2 && n !== 12 ? "nd" : n % 10 === 3 && n !== 13 ? "rd" : "th";
  return `${n}${suffix}`;
}
