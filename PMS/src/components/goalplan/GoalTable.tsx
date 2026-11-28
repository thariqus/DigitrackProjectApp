import { Fragment, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import type { PlanGoal, PlanPerspective } from "@/hooks/goalplan";
import { DirectionSelect, IconButton, NumberInput } from "./fields";
import { AddedTag, GoalDetailRow, GoalNameCell } from "./GoalCells";

const QUARTERS = ["Q1", "Q2", "Q3", "Q4"] as const;
type QuarterField = "q1_target" | "q2_target" | "q3_target" | "q4_target";
const quarterField = (q: string) => `${q.toLowerCase()}_target` as QuarterField;

interface Props {
  goals: PlanGoal[];
  perspectives: PlanPerspective[];
  editable: boolean;
  onChange: (goals: PlanGoal[]) => void;
}

export default function GoalTable({ goals, perspectives, editable, onChange }: Props) {
  const columns = 8 + (editable ? 1 : 0);
  // Only the goal being worked on shows its Description and Measure.
  const [active, setActive] = useState<number | null>(null);
  const update = (index: number, patch: Partial<PlanGoal>) =>
    onChange(goals.map((g, i) => (i === index ? { ...g, ...patch } : g)));
  // Yearly target is split across Q1-Q4; a quarter change makes the year their sum.
  const setYearly = (index: number, value: number) => update(index, { yearly_target: value, ...splitYearly(value) });
  const setQuarter = (index: number, field: QuarterField, value: number) => {
    const next = { ...goals[index], [field]: value };
    update(index, { [field]: value, yearly_target: round(QUARTERS.reduce((s, q) => s + Number(next[quarterField(q)] || 0), 0)) });
  };
  const number = (label: string, value: number, onValue: (v: number) => void, width = "w-11") =>
    editable ? <NumberInput label={label} value={value} onChange={onValue} className={width} quiet /> : value;

  return (
    <div className="min-h-40 w-full flex-1 overflow-auto rounded-lg border">
      <table className="w-full min-w-[900px] table-fixed text-sm">
        <thead className="sticky top-0 z-10 border-b bg-gray-50 text-xs text-gray-600">
          <tr>
            <th className="w-1/4 px-3 py-3 text-left">Goal{editable && <span className="text-red-600"> *</span>}</th>
            <th className="px-1 py-3 text-center">U/D</th>
            <th className="px-1 py-3 text-right leading-tight">Weightage %</th>
            <th className="px-1 py-3 text-right leading-tight">Yearly target</th>
            {QUARTERS.map((q) => (
              <th key={q} className="px-1 py-3 text-right leading-tight">{q}</th>
            ))}
            {editable && <th className="w-12 px-2 py-3" />}
          </tr>
        </thead>
        <tbody>
          {perspectives.map((p) => {
            const rows = goals.map((goal, index) => ({ goal, index })).filter((r) => r.goal.perspective === p.perspective);
            // A perspective shows here only once it has a weightage (or still holds goals).
            if (!rows.length && (!editable || !(Number(p.weightage) > 0))) return null;
            const total = rows.reduce((sum, r) => sum + Number(r.goal.weightage || 0), 0);
            const matches = total === Number(p.weightage || 0);
            return [
              <tr key={`${p.perspective}-head`} className="border-b bg-rose-50/60">
                <td colSpan={columns} className="px-3 py-2">
                  <div className="flex items-center justify-between gap-3 text-xs">
                    <span>
                      <span className="font-semibold text-gray-800">{p.perspective}</span>
                      <span className="text-gray-500"> · {p.weightage}%</span>
                      <span className={`ml-2 ${matches ? "text-success-600" : "text-error-600"}`}>goals {total} of {p.weightage}%</span>
                    </span>
                    {editable && (
                      <button type="button" className="inline-flex items-center gap-1 font-medium text-[#972e26] hover:underline"
                        onClick={() => { onChange([...goals, emptyGoal(p.perspective)]); setActive(goals.length); }}>
                        <Plus className="size-4" /> Add goal
                      </button>
                    )}
                  </div>
                </td>
              </tr>,
              ...rows.map(({ goal, index }) => (
                <Fragment key={index}>
                <tr className={`align-top cursor-pointer ${active === index ? "" : "border-b"}`}
                  onClick={() => setActive(index)} onFocus={() => setActive(index)}>
                  <GoalNameCell label="Goal" value={goal.goal} editable={editable} expanded={active === index}
                    onToggle={() => setActive(active === index ? null : index)}
                    onChange={(v) => update(index, { goal: v })}>
                    {goal.added_in && <AddedTag quarter={goal.added_in} />}
                  </GoalNameCell>
                  <td className="px-1 py-2 text-center">
                    {editable ? (
                      <DirectionSelect value={goal.direction} onChange={(v) => update(index, { direction: v })} />
                    ) : (
                      goal.direction
                    )}
                  </td>
                  <td className="px-1 py-2 text-right">{number("Weightage", goal.weightage, (v) => update(index, { weightage: v }))}</td>
                  <td className="px-1 py-2 text-right font-medium">{number("Yearly target", goal.yearly_target, (v) => setYearly(index, v), "w-12")}</td>
                  {QUARTERS.map((q) => (
                    <td key={q} className="px-1 py-2 text-right whitespace-nowrap">
                      {number(`${q} target`, goal[quarterField(q)], (v) => setQuarter(index, quarterField(q), v))}
                    </td>
                  ))}
                  {editable && (
                    <td className="px-1 py-2 text-center">
                      <IconButton label={`Delete ${goal.goal || "goal"}`} onClick={() => onChange(goals.filter((_, i) => i !== index))}>
                        <Trash2 className="size-4" />
                      </IconButton>
                    </td>
                  )}
                </tr>
                {active === index && (
                  <GoalDetailRow id={`goal-${index}`} columns={columns} description={goal.description} measure={goal.measure}
                    editable={editable} onDescription={(v) => update(index, { description: v })} onMeasure={(v) => update(index, { measure: v })} />
                )}
                </Fragment>
              )),
            ];
          })}
          {!perspectives.some((p) => Number(p.weightage) > 0) && goals.length === 0 && (
            <tr><td colSpan={columns} className="p-6 text-center text-gray-500">Give a perspective a weightage to add goals under it</td></tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

const round = (n: number) => Math.round(n * 100) / 100;

// Even split; the last quarter takes the rounding difference so the four always add up to the year.
function splitYearly(total: number) {
  const each = round(total / 4);
  return { q1_target: each, q2_target: each, q3_target: each, q4_target: round(total - each * 3) };
}

function emptyGoal(perspective: string): PlanGoal {
  return {
    perspective, goal: "", description: "", measure: "", direction: "U", weightage: 0,
    yearly_target: 0, q1_target: 0, q2_target: 0, q3_target: 0, q4_target: 0,
  };
}
