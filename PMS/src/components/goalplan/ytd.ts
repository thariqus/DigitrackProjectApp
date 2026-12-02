import type { QuarterItem, Uom } from "@/hooks/goalplan";

// Same rules as the server (helpers/goal_achievement.py).
const AVERAGED: Uom[] = ["Percentage", "Text"];
const round = (n: number) => Math.round(n * 100) / 100;

function yearValue(uom: Uom | undefined, values: number[]) {
  if (!values.length) return 0;
  const sum = values.reduce((s, v) => s + Number(v || 0), 0);
  return round(AVERAGED.includes(uom ?? null) ? sum / values.length : sum);
}

export function achievementOf(uom: Uom | undefined, direction: "U" | "D", target: number, actual: number) {
  if (uom === "Text") return actual;
  if (direction === "D") return actual <= 0 ? 100 : round((target / actual) * 100);
  return target > 0 ? round((actual / target) * 100) : 0;
}

export interface Ytd { target: number; actual: number; pct: number }

// This quarter plus the approved quarters before it. `actual` overrides the item's own actual
// (a Text goal's rating while the manager approves); null leaves this quarter out.
export function ytdOf(item: QuarterItem, actual: number | null = Number(item.actual || 0)): Ytd {
  const targets = (item.earlier_targets ?? []).map(Number);
  const actuals = (item.earlier_actuals ?? []).map(Number);
  if (actual !== null) {
    targets.push(Number(item.target || 0));
    actuals.push(actual);
  }
  const target = yearValue(item.uom, targets);
  const total = yearValue(item.uom, actuals);
  return { target, actual: total, pct: achievementOf(item.uom, item.direction, target, total) };
}

export const weighted = (pct: number, weightage: number) => (pct * Number(weightage || 0)) / 100;
