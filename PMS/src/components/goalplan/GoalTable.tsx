import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import type { PlanGoal, PlanPerspective } from "@/hooks/goalplan";
import { DirectionSelect, IconButton, NumberInput, UomSelect, uomLabel } from "./fields";
import { limitWeight, sumWeight, weightLeft } from "./weightage";
import { AddedTag, GoalDetailPanel, GoalNameCell, PerspectiveName, openRowOnClick } from "./GoalCells";

const QUARTERS = ["Q1", "Q2", "Q3", "Q4"] as const;
type QuarterField = "q1_target" | "q2_target" | "q3_target" | "q4_target";
const quarterField = (q: string) => `${q.toLowerCase()}_target` as QuarterField;

interface Props {
  goals: PlanGoal[];
  perspectives: PlanPerspective[];
  editable: boolean;
  onChange: (goals: PlanGoal[]) => void;
  showYtd?: boolean; // approved plan: year to date from the approved quarters
  onOpenPerspective?: (perspective: string) => void; // clicking a perspective opens its goals in a pop-up
}

export default function GoalTable({ goals, perspectives, editable, onChange, showYtd = false, onOpenPerspective }: Props) {
  const ytd = showYtd && !editable;
  const columns = 9 + (editable ? 1 : 0) + (ytd ? 3 : 0);
  // One perspective (the perspective's pop-up) totals its own goals; the full table totals the plan.
  const single = perspectives.length === 1 ? perspectives[0].perspective : null;
  const total = sumWeight(single ? goals.filter((g) => g.perspective === single) : goals);
  // Only the goal being worked on shows its details, in the side panel.
  const [active, setActive] = useState<number | null>(null);
  const open = active !== null ? goals[active] : undefined;
  const update = (index: number, patch: Partial<PlanGoal>) =>
    onChange(goals.map((g, i) => (i === index ? { ...g, ...patch } : g)));
  const weightOthersLeave = (index: number) => weightLeft(100, goals.filter((_, i) => i !== index));
  const setUom = (index: number, uom: PlanGoal["uom"]) =>
    update(index, uom === "Text" ? { uom, yearly_target: 0, ...spreadYearly(uom, 0) } : { uom, ...spreadYearly(uom, goals[index].yearly_target) });
  // The yearly target sets Q1-Q4, and a quarter change sets the year: see spreadYearly and yearFromQuarters.
  const setYearly = (index: number, value: number) => update(index, { yearly_target: value, ...spreadYearly(goals[index].uom, value) });
  const setQuarter = (index: number, field: QuarterField, value: number) => {
    const next = { ...goals[index], [field]: value };
    update(index, { [field]: value, yearly_target: yearFromQuarters(next) });
  };
  const number = (label: string, value: number, onValue: (v: number) => void, width = "w-11") =>
    editable ? <NumberInput label={label} value={value} onChange={onValue} className={width} quiet /> : value;

  return (
    // The table, and the open goal's details in a panel on its right.
    <div className="flex min-h-40 w-full flex-1">
      <div className="min-w-0 flex-1 overflow-auto rounded-lg border">
      <table className={`w-full ${ytd ? "min-w-[1200px]" : "min-w-[1000px]"} table-fixed text-sm`}>
        <thead className="sticky top-0 z-10 border-b bg-gray-50 text-xs text-gray-600">
          <tr>
            <th className="w-1/4 px-3 py-3 text-left">Goal{editable && <span className="text-red-600"> *</span>}</th>
            <th className="w-20 px-1 py-3 text-center">UOM{editable && <span className="text-red-600"> *</span>}</th>
            <th className="px-1 py-3 text-center">U/D</th>
            <th className="px-1 py-3 text-right leading-tight">Weightage %</th>
            <th className="px-1 py-3 text-right leading-tight">Yearly target</th>
            {QUARTERS.map((q) => (
              <th key={q} className="px-1 py-3 text-right leading-tight">{q}</th>
            ))}
            {ytd && (
              <>
                <th className="border-l px-1 py-3 text-right leading-tight">YTD target</th>
                <th className="px-1 py-3 text-right leading-tight">YTD actual</th>
                <th className="px-1 py-3 text-right leading-tight">YTD %</th>
              </>
            )}
            {editable && <th className="w-12 px-2 py-3" />}
          </tr>
        </thead>
        <tbody>
          {perspectives.map((p) => {
            const rows = goals.map((goal, index) => ({ goal, index })).filter((r) => r.goal.perspective === p.perspective);
            // While editing, every perspective shows so goals can be added to it.
            if (!rows.length && !editable) return null;
            return [
              <tr key={`${p.perspective}-head`} className="border-b bg-rose-50/60">
                <td colSpan={columns} className="px-3 py-2">
                  <div className="flex items-center gap-2 text-xs">
                    <PerspectiveName name={p.perspective} onOpen={onOpenPerspective} />
                    <span className="font-medium text-gray-600">{Number(p.weightage || 0)}%</span>
                    {editable && (
                      <button type="button" aria-label={`Add goal to ${p.perspective}`} title="Add goal"
                        className="rounded p-0.5 text-[#972e26] hover:bg-rose-100"
                        onClick={() => { onChange([...goals, emptyGoal(p.perspective)]); setActive(goals.length); }}>
                        <Plus className="size-4" />
                      </button>
                    )}
                  </div>
                </td>
              </tr>,
              ...rows.map(({ goal, index }) => (
                <tr key={index} className={`align-top cursor-pointer border-b ${active === index ? "bg-rose-50/40" : "hover:bg-gray-50/60"}`}
                  onClick={openRowOnClick(active, index, setActive)} onFocus={openRowOnClick(active, index, setActive)}>
                  <GoalNameCell label="Goal" value={goal.goal} editable={editable} expanded={active === index}
                    onToggle={() => setActive(active === index ? null : index)}
                    onChange={(v) => update(index, { goal: v })}>
                    {goal.added_in && <AddedTag quarter={goal.added_in} />}
                  </GoalNameCell>
                  <td className="px-1 py-2 text-center">
                    {editable ? <UomSelect value={goal.uom} onChange={(v) => setUom(index, v)} /> : uomLabel(goal.uom)}
                  </td>
                  <td className="px-1 py-2 text-center">
                    {editable ? (
                      <DirectionSelect value={goal.direction} onChange={(v) => update(index, { direction: v })} />
                    ) : (
                      goal.direction
                    )}
                  </td>
                  <td className="px-1 py-2 text-right">{number("Weightage", goal.weightage, (v) => update(index, { weightage: limitWeight(v, weightOthersLeave(index), "Total weightage") }))}</td>
                  <td className="px-1 py-2 text-right font-medium">{goal.uom === "Text" ? "-" : number("Yearly target", goal.yearly_target, (v) => setYearly(index, v), "w-12")}</td>
                  {QUARTERS.map((q) => (
                    <td key={q} className="px-1 py-2 text-right whitespace-nowrap">
                      {goal.uom === "Text" ? "-" : number(`${q} target`, goal[quarterField(q)], (v) => setQuarter(index, quarterField(q), v))}
                    </td>
                  ))}
                  {ytd && (
                    <>
                      <td className="border-l px-1 py-2 text-right text-gray-500">{goal.uom === "Text" ? "-" : goal.ytd_target ?? 0}</td>
                      <td className="px-1 py-2 text-right text-gray-500">{goal.actual_to_date ?? 0}{goal.uom === "Text" && "%"}</td>
                      <td className="px-1 py-2 text-right font-medium">{goal.achievement_pct ?? 0}%</td>
                    </>
                  )}
                  {editable && (
                    <td className="px-1 py-2 text-center">
                      <IconButton label={`Delete ${goal.goal || "goal"}`} onClick={() => { setActive(null); onChange(goals.filter((_, i) => i !== index)); }}>
                        <Trash2 className="size-4" />
                      </IconButton>
                    </td>
                  )}
                </tr>
              )),
            ];
          })}
          {!editable && goals.length === 0 && (
            <tr><td colSpan={columns} className="p-6 text-center text-gray-500">No goals yet</td></tr>
          )}
        </tbody>
        <tfoot className="sticky bottom-0 z-10 border-t bg-gray-50 text-sm font-semibold">
          <tr>
            <td colSpan={3} className="px-3 py-2 text-gray-800">{single ? `${single} total` : "Total (must be 100%)"}</td>
            <td className={`px-2 py-2 text-right ${single ? "text-gray-800" : total === 100 ? "text-st-approved" : "text-st-rejected"}`}>{total}%</td>
            <td colSpan={columns - 4} />
          </tr>
        </tfoot>
      </table>
      </div>
      <GoalDetailPanel id={`goal-${active}`} open={!!open} goal={open?.goal} onClose={() => setActive(null)}
        description={open?.description} measure={open?.measure} editable={editable}
        onDescription={(v) => update(active!, { description: v })} onMeasure={(v) => update(active!, { measure: v })}
        support={open?.support_required} supportEditable={editable} onSupport={(v) => update(active!, { support_required: v })} />
    </div>
  );
}

const round = (n: number) => Math.round(n * 100) / 100;

// Percentage: the year is the average of the quarters. Anything else: their sum.
export function yearFromQuarters(goal: PlanGoal) {
  const sum = QUARTERS.reduce((s, q) => s + Number(goal[quarterField(q)] || 0), 0);
  return round(goal.uom === "Percentage" ? sum / 4 : sum);
}

// Percentage: the same % every quarter. Anything else: an even split; the last quarter takes
// the rounding difference so the four always add up to the year.
function spreadYearly(uom: PlanGoal["uom"], total: number) {
  if (uom === "Percentage") return { q1_target: total, q2_target: total, q3_target: total, q4_target: total };
  const each = round(total / 4);
  return { q1_target: each, q2_target: each, q3_target: each, q4_target: round(total - each * 3) };
}

function emptyGoal(perspective: string): PlanGoal {
  return {
    perspective, goal: "", description: "", measure: "", uom: "", direction: "U", weightage: 0,
    yearly_target: 0, q1_target: 0, q2_target: 0, q3_target: 0, q4_target: 0,
  };
}
