import type { AdhocApprover, LevelInput } from "@/types/adhoc";

export interface PickedApprover {
  employee: string;
  full_name: string;
  /** Must sign an attached file to approve. */
  sign?: boolean;
}

/** One level while it is being edited; `id` only keeps React and dragging stable. */
export interface DraftLevel {
  id: string;
  name: string;
  approvers: PickedApprover[];
}

let lastId = 0;
export const newLevel = (approvers: PickedApprover[] = [], name = ""): DraftLevel => ({ id: `level-${++lastId}`, name, approvers });

export const everyone = (levels: DraftLevel[]) => levels.flatMap((l) => l.approvers);

export const toLevelInput = (levels: DraftLevel[]): LevelInput[] =>
  levels.map((l) => ({ name: l.name.trim(), approvers: l.approvers.map((a) => ({ employee: a.employee, sign: !!a.sign })) }));

export interface RequestLevel {
  number: number;
  name: string;
  rows: AdhocApprover[];
}

/** The approvers of a request grouped by level, first level first. */
export function groupByLevel(approvers: AdhocApprover[]): RequestLevel[] {
  const levels = new Map<number, RequestLevel>();
  for (const row of [...approvers].sort((a, b) => a.level - b.level)) {
    const level = levels.get(row.level) ?? { number: row.level, name: row.level_name ?? "", rows: [] };
    level.rows.push(row);
    levels.set(row.level, level);
  }
  return [...levels.values()];
}

export const isOpenRow = (row: AdhocApprover) => row.status === "Waiting" || row.status === "Pending";

export const levelTitle = (number: number, name?: string | null) => (name ? `Level ${number} · ${name}` : `Level ${number}`);
