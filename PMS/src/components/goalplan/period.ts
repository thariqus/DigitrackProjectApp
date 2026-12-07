import type { QuarterPeriod } from "@/hooks/goalplan";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

// "2031-01-01" -> "01 Jan"
const dayMonth = (date: string) => {
  const [, month, day] = date.split("-");
  return `${day} ${MONTHS[Number(month) - 1] ?? ""}`;
};

// A quarter's dates from the period table, e.g. "01 Jan - 31 Mar"; undefined until HR opens the quarter.
export const periodLabel = (period?: QuarterPeriod | null) =>
  period ? `${dayMonth(period.from)} - ${dayMonth(period.to)}` : undefined;
