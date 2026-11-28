import { Fragment, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import type { PlanPerspective, QuarterItem } from "@/hooks/goalplan";
import { DirectionSelect, IconButton, NumberInput } from "./fields";
import { AddedTag, GoalDetailRow, GoalNameCell } from "./GoalCells";

interface Props {
  quarter: string;
  items: QuarterItem[];
  perspectives: PlanPerspective[];
  editable: boolean;
  onChange: (items: QuarterItem[]) => void;
}

// Same rule as the server: U = actual / target, D = target / actual (an actual of 0 on D is 100%).
export function achievement(item: QuarterItem) {
  const target = Number(item.target || 0);
  const actual = Number(item.actual || 0);
  if (item.direction === "D") return actual <= 0 ? 100 : Math.round((target / actual) * 10000) / 100;
  return target > 0 ? Math.round((actual / target) * 10000) / 100 : 0;
}

export default function QuarterGoalTable({ quarter, items, perspectives, editable, onChange }: Props) {
  const columns = editable ? 8 : 7;
  // Only the goal being worked on shows its Description and Measure.
  const [active, setActive] = useState<number | null>(null);
  const update = (index: number, patch: Partial<QuarterItem>) =>
    onChange(items.map((item, i) => (i === index ? { ...item, ...patch } : item)));
  const addGoal = (perspective: string) => {
    setActive(items.length);
    onChange([...items, { plan_item: null, perspective, goal: "", description: "", measure: "", direction: "U", weightage: 0, target: 0, actual: 0 }]);
  };

  return (
    <div className="min-h-40 w-full flex-1 overflow-auto rounded-lg border">
      <table className="w-full min-w-[900px] table-fixed text-sm">
        <thead className="sticky top-0 z-10 border-b bg-gray-50 text-xs text-gray-600">
          <tr>
            <th className="w-1/4 px-3 py-3 text-left">Goal</th>
            <th className="px-1 py-3 text-center">U/D</th>
            <th className="px-1 py-3 text-right leading-tight">Weightage %</th>
            <th className="px-1 py-3 text-right leading-tight">Yearly target</th>
            <th className="px-1 py-3 text-right leading-tight">{quarter} target</th>
            <th className="px-1 py-3 text-right leading-tight">Actual</th>
            <th className="px-1 py-3 text-right leading-tight">Achievement</th>
            {editable && <th className="w-12 px-2 py-3" />}
          </tr>
        </thead>
        <tbody>
          {perspectives.map((p) => {
            const rows = items.map((item, index) => ({ item, index })).filter((r) => r.item.perspective === p.perspective);
            const total = rows.reduce((sum, r) => sum + Number(r.item.weightage || 0), 0);
            return [
              <tr key={`${p.perspective}-head`} className="border-b bg-rose-50/60">
                <td colSpan={columns} className="px-3 py-2">
                  <div className="flex items-center justify-between gap-3 text-xs">
                    <span>
                      <span className="font-semibold text-gray-800">{p.perspective}</span>
                      <span className="text-gray-500"> · {p.weightage}% (fixed)</span>
                      <span className={`ml-2 ${total === Number(p.weightage) ? "text-success-600" : "text-error-600"}`}>goals {total} of {p.weightage}%</span>
                    </span>
                    {editable && (
                      <button type="button" className="inline-flex items-center gap-1 font-medium text-[#972e26] hover:underline" onClick={() => addGoal(p.perspective)}>
                        <Plus className="size-4" /> Add goal
                      </button>
                    )}
                  </div>
                </td>
              </tr>,
              ...rows.map(({ item, index }) => {
                const isNew = !item.plan_item; // only goals added this quarter can be renamed or deleted
                // A goal added in an earlier quarter has no planned target, so it is set each quarter.
                const ownTarget = isNew || !!item.added_in;
                return (
                  <Fragment key={index}>
                  <tr className={`align-top cursor-pointer ${active === index ? "" : "border-b"}`}
                    onClick={() => setActive(index)} onFocus={() => setActive(index)}>
                      <GoalNameCell label="Goal" value={item.goal} editable={editable && isNew} expanded={active === index}
                        onToggle={() => setActive(active === index ? null : index)}
                        onChange={(v) => update(index, { goal: v })}>
                        {(isNew || item.added_in) && <AddedTag quarter={item.added_in || quarter} />}
                      </GoalNameCell>
                      <td className="px-1 py-2 text-center">
                        {editable && isNew ? (
                          <DirectionSelect value={item.direction} onChange={(v) => update(index, { direction: v })} />
                        ) : (
                          item.direction
                        )}
                      </td>
                      <td className="px-1 py-2 text-right">
                        {editable ? <NumberInput label="Weightage" value={item.weightage} onChange={(v) => update(index, { weightage: v })} className="w-11" quiet /> : `${item.weightage}%`}
                      </td>
                      <td className="px-1 py-2 text-right text-gray-500">{isNew ? "-" : item.yearly_target}</td>
                      <td className="px-1 py-2 text-right">
                        {editable && ownTarget ? <NumberInput label={`${quarter} target`} value={item.target} onChange={(v) => update(index, { target: v })} className="w-11" quiet /> : item.target}
                      </td>
                      <td className="px-1 py-2 text-right">
                        {editable ? <NumberInput label="Actual" value={item.actual} onChange={(v) => update(index, { actual: v })} className="w-11" quiet /> : item.actual}
                      </td>
                      <td className="px-1 py-2 text-right font-medium">{achievement(item)}%</td>
                      {editable && (
                        <td className="px-1 py-2 text-center">
                          {isNew && (
                            <IconButton label={`Delete ${item.goal || "goal"}`} onClick={() => onChange(items.filter((_, i) => i !== index))}>
                              <Trash2 className="size-4" />
                            </IconButton>
                          )}
                        </td>
                      )}
                    </tr>
                    {active === index && (
                      <GoalDetailRow id={`qgoal-${index}`} columns={columns} description={item.description} measure={item.measure}
                        editable={editable && isNew} onDescription={(v) => update(index, { description: v })} onMeasure={(v) => update(index, { measure: v })} />
                    )}
                  </Fragment>
                );
              }),
            ];
          })}
        </tbody>
      </table>
    </div>
  );
}
