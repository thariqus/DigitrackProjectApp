import type { QuarterItem, Uom } from "@/hooks/goalplan";

// Same rules as the server (helpers/goal_achievement.py).
const AVERAGED: Uom[] = ["Percentage", "Text"];
// Half up at 2 decimals, through the decimal text so 119.625 gives 119.63 as on the server (round2).
export const round2 = (n: number) => Number(`${Math.round(Number(`${Number(n) || 0}e2`))}e-2`);
const round = round2;

// Achievement is capped at the Max value in PMS Settings (0: no cap), as on the server (cap_pct).
let maxPct = 0;
export function setAchievementCap(value: number | null | undefined) {
  maxPct = Number(value) || 0;
}
const capped = (pct: number) => {
  const floor = Math.max(pct, 0);
  return maxPct ? Math.min(floor, maxPct) : floor;
};

function yearValue(uom: Uom | undefined, values: number[]) {
  if (!values.length) return 0;
  const sum = values.reduce((s, v) => s + Number(v || 0), 0);
  return round(AVERAGED.includes(uom ?? null) ? sum / values.length : sum);
}

export function achievementOf(uom: Uom | undefined, direction: "U" | "D", target: number, actual: number) {
  return capped(rawAchievement(uom, direction, target, actual));
}

function rawAchievement(uom: Uom | undefined, direction: "U" | "D", target: number, actual: number) {
  if (uom === "Text") return actual;
  if (direction === "D") return actual <= 0 ? 100 : round((target / actual) * 100);
  return target > 0 ? round((actual / target) * 100) : 0;
}

export interface Ytd { target: number; actual: number; pct: number }

// This quarter plus the approved quarters before it. `actual` overrides the item's own actual
// (a Text goal's rating while the manager approves); null leaves this quarter out. A quarter
// whose actual is not entered yet is left out too, so it does not pull YTD down as a 0.
export function ytdOf(item: QuarterItem, actual: number | null = enteredActual(item)): Ytd {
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

// Each goal's weighted score is rounded, then added up, as on the server.
function enteredActual(item: QuarterItem) {
  return item.actual == null || String(item.actual) === "" ? null : Number(item.actual);
}

export const weighted = (pct: number, weightage: number) => round2((pct * Number(weightage || 0)) / 100);
