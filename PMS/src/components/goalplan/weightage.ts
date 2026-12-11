import { toast } from "sonner";

type Weighted = { perspective: string; weightage: number };

export const roundWeight = (n: number) => Math.round(n * 100) / 100;
export const sumWeight = (rows: { weightage: number }[]) => roundWeight(rows.reduce((sum, r) => sum + Number(r.weightage || 0), 0));

// What is left of the limit once every other row is counted.
export const weightLeft = (limit: number, others: { weightage: number }[]) => Math.max(0, roundWeight(limit - sumWeight(others)));

// Keeps an entry within what is left, and says so when it had to be reduced.
export function limitWeight(value: number, left: number, name: string) {
  if (value > left) toast.info(`${name}: ${left}% is left`, { id: "weightage-limit" });
  return Math.min(Math.max(0, value), left);
}

// A goal's weightage stays within its perspective. `index` is the goal being edited; -1 for a new one.
export function goalWeightLeft(rows: Weighted[], perspective: { perspective: string; weightage: number }, index: number) {
  return weightLeft(Number(perspective.weightage || 0), rows.filter((r, i) => i !== index && r.perspective === perspective.perspective));
}

// Names are compared without case and outer spaces, as on the server.
export function hasDuplicateNames(rows: { goal: string }[]) {
  const names = rows.map((r) => r.goal.trim().toLowerCase()).filter(Boolean);
  return new Set(names).size !== names.length;
}
