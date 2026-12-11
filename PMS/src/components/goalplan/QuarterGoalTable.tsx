import { useState } from "react";
import { AlertTriangle, Plus, Trash2 } from "lucide-react";
import type { PlanPerspective, QuarterItem } from "@/hooks/goalplan";
import { DirectionSelect, IconButton, NUMBER_CLASS, Num, NumberInput, OptionalNumberInput, UomSelect, formatNumber, uomLabel } from "./fields";
import { goalWeightLeft, limitWeight, sumWeight } from "./weightage";
import { AddedTag, GoalDetailPanel, GoalNameCell, PerspectiveName, openRowOnClick } from "./GoalCells";
import { achievementOf, ytdOf } from "./ytd";

// What the manager typed for each Text goal; empty until rated.
export type TextRatings = Record<string, string>;

export const isRated = (rating?: string) => Boolean(rating?.trim()) && Number(rating) >= 0 && Number(rating) <= 100;

interface Props {
  quarter: string;
  items: QuarterItem[];
  perspectives: PlanPerspective[];
  editable: boolean;
  approved?: boolean;
  onChange: (items: QuarterItem[]) => void;
  // Manager approving: rates the Text goals, by item name.
  ratings?: TextRatings;
  onRate?: (name: string, rating: string) => void;
  onOpenPerspective?: (perspective: string) => void; // clicking a perspective opens its goals in a pop-up
}

// Same rule as the server: U = actual / target, D = target / actual (an actual of 0 on D is 100%).
export const achievement = (item: QuarterItem) =>
  achievementOf(item.uom, item.direction, Number(item.target || 0), Number(item.actual || 0));

// Hover text for an achievement: what it was worked out from.
// An actual this many times the target is probably a typing mistake (an extra 0).
const FAR_FACTOR = 3;
function farFromTarget(item: Pick<QuarterItem, "direction" | "target" | "actual">) {
  const target = Number(item.target || 0), actual = Number(item.actual || 0);
  if (target <= 0 || actual <= 0) return false;
  return item.direction === "D" ? target / actual > FAR_FACTOR : actual / target > FAR_FACTOR;
}

export function achievedTitle(item: Pick<QuarterItem, "uom" | "direction" | "target" | "actual">) {
  if (item.uom === "Text") return `Rated ${formatNumber(item.actual ?? 0)}% by the manager`;
  const rule = item.direction === "D" ? "lower is better: target ÷ actual" : "higher is better: actual ÷ target";
  return `Actual ${formatNumber(item.actual ?? 0)} against target ${formatNumber(item.target ?? 0)} (${rule})`;
}

// YTD including this quarter. A Text goal counts this quarter once it is rated.
export function quarterYtd(item: QuarterItem, approved: boolean, rating?: string) {
  if (item.uom !== "Text" || approved) return ytdOf(item);
  return ytdOf(item, isRated(rating) ? Number(rating) : null);
}

export default function QuarterGoalTable({ quarter, items, perspectives, editable, approved = false, onChange, ratings = {}, onRate, onOpenPerspective }: Props) {
  const columns = editable ? 12 : 11;
  // Only the goal being worked on shows its details, in the side panel.
  const [active, setActive] = useState<number | null>(null);
  const open = active !== null ? items[active] : undefined;
  const openIsNew = !!open && !open.plan_item;
  const update = (index: number, patch: Partial<QuarterItem>) =>
    onChange(items.map((item, i) => (i === index ? { ...item, ...patch } : item)));
  const addGoal = (p: PlanPerspective) => {
    setActive(items.length);
    onChange([...items, { plan_item: null, perspective: p.perspective, goal: "", description: "", measure: "", uom: "", direction: "U", weightage: goalWeightLeft(items, p, -1), target: 0, actual: null }]);
  };

  return (
    // The table, and the open goal's details in a panel on its right.
    <div className="flex min-h-40 w-full flex-1">
      <div className="min-w-0 flex-1 overflow-auto rounded-lg border">
      <table className="w-full min-w-[1100px] table-fixed text-sm goal-table">
        <thead className="sticky top-0 z-10 border-b bg-gray-50 text-xs text-gray-600">
          <tr>
            <th className="w-1/4 px-3 py-3 text-left">Goal</th>
            <th className="w-20 px-1 py-3 text-center">UOM</th>
            <th className="px-1 py-3 text-center">U/D</th>
            <th className="px-1 py-3 text-right leading-tight">Weightage %</th>
            <th className="px-1 py-3 text-right leading-tight">Yearly target</th>
            <th className="px-1 py-3 text-right leading-tight">{quarter} target</th>
            <th className="px-1 py-3 text-right leading-tight">Actual</th>
            <th className="px-1 py-3 text-right leading-tight">Achievement</th>
            <th className="px-1 py-3 text-right leading-tight">YTD target</th>
            <th className="px-1 py-3 text-right leading-tight">YTD actual</th>
            <th className="px-1 py-3 text-right leading-tight">YTD %</th>
            {editable && <th className="w-12 px-2 py-3" />}
          </tr>
        </thead>
        <tbody>
          {perspectives.map((p) => {
            const rows = items.map((item, index) => ({ item, index })).filter((r) => r.item.perspective === p.perspective);
            const total = sumWeight(rows.map((r) => r.item));
            return [
              <tr key={`${p.perspective}-head`} className="border-b bg-rose-50/60">
                <td colSpan={columns} className="px-3 py-2">
                  <div className="flex items-center justify-between gap-3 text-xs">
                    <span>
                      <PerspectiveName name={p.perspective} onOpen={onOpenPerspective} />
                      <span className="text-gray-500"> · {p.weightage}% (fixed)</span>
                      <span className={`ml-2 ${total === Number(p.weightage) ? "text-st-approved" : "text-st-rejected"}`}>goals {total} of {p.weightage}%</span>
                    </span>
                    {editable && (
                      <button type="button" className="inline-flex items-center gap-1 font-medium text-[#972e26] hover:underline" onClick={() => addGoal(p)}>
                        <Plus className="size-4" /> Add goal
                      </button>
                    )}
                  </div>
                </td>
              </tr>,
              ...rows.map(({ item, index }) => {
                const isNew = !item.plan_item; // only goals added this quarter can be renamed or deleted
                // A goal added in an earlier quarter has no planned target, so it is set each quarter.
                const isText = item.uom === "Text";
                const ownTarget = isNew || !!item.added_in;
                const ytd = quarterYtd(item, approved, ratings[item.name ?? ""]);
                return (
                  <tr key={index} className={`align-top cursor-pointer border-b ${active === index ? "bg-rose-50/40" : "hover:bg-gray-50/60"}`}
                    onClick={openRowOnClick(active, index, setActive)} onFocus={openRowOnClick(active, index, setActive)}>
                      <GoalNameCell label="Goal" value={item.goal} editable={editable && isNew} expanded={active === index}
                        onToggle={() => setActive(active === index ? null : index)}
                        onChange={(v) => update(index, { goal: v })}>
                        {(isNew || item.added_in) && <AddedTag quarter={item.added_in || quarter} />}
                      </GoalNameCell>
                      <td className="px-1 py-2 text-center">
                        {editable && isNew
                          ? <UomSelect value={item.uom} onChange={(uom) => update(index, uom === "Text" ? { uom, target: 0, actual: 0 } : { uom })} />
                          : uomLabel(item.uom)}
                      </td>
                      <td className="px-1 py-2 text-center">
                        {editable && isNew ? (
                          <DirectionSelect value={item.direction} onChange={(v) => update(index, { direction: v })} />
                        ) : (
                          item.direction
                        )}
                      </td>
                      <td className="px-1 py-2 text-right">
                        {editable ? <NumberInput label="Weightage" value={item.weightage} onChange={(v) => update(index, { weightage: limitWeight(v, goalWeightLeft(items, p, index), p.perspective) })} className="w-11" quiet /> : `${item.weightage}%`}
                      </td>
                      {/* A goal added in a quarter has no yearly plan target: "-" before and after approval. */}
                      <td className="px-1 py-2 text-right text-gray-500">{ownTarget || isText ? "-" : <Num value={item.yearly_target} />}</td>
                      <td className="px-1 py-2 text-right">
                        {isText ? "-" : editable && ownTarget ? <NumberInput label={`${quarter} target`} value={item.target} onChange={(v) => update(index, { target: v })} className="w-11" quiet /> : <Num value={item.target} />}
                      </td>
                      <td className="px-1 py-2 text-right">
                        {isText
                          ? <TextActual item={item} approved={approved} rating={ratings[item.name ?? ""]} onRate={onRate} />
                          : editable
                            ? <span className="inline-flex items-center justify-end gap-0.5">
                                {farFromTarget(item) && (
                                  <span title={`Please check this value: it is more than ${FAR_FACTOR} times the target.`} aria-label="Please check this value">
                                    <AlertTriangle className="size-3.5 text-st-pending" />
                                  </span>
                                )}
                                <OptionalNumberInput label="Actual" value={item.actual} onChange={(v) => update(index, { actual: v })} className="w-11" quiet />
                              </span>
                            : <Num value={item.actual} />}
                      </td>
                      <td className="px-1 py-2 text-right font-medium" title={isText && !approved ? undefined : achievedTitle(item)}>{isText && !approved ? "-" : `${achievement(item)}%`}</td>
                      <td className="px-1 py-2 text-right text-gray-500">{isText ? "-" : <Num value={ytd.target} />}</td>
                      <td className="px-1 py-2 text-right text-gray-500">{isText ? `${ytd.actual}%` : <Num value={ytd.actual} />}</td>
                      <td className="px-1 py-2 text-right font-medium" title={isText ? undefined : achievedTitle({ ...item, target: ytd.target, actual: ytd.actual })}>{ytd.pct}%</td>
                      {editable && (
                        <td className="px-1 py-2 text-center">
                          {isNew && (
                            <IconButton label={`Delete ${item.goal || "goal"}`} onClick={() => { setActive(null); onChange(items.filter((_, i) => i !== index)); }}>
                              <Trash2 className="size-4" />
                            </IconButton>
                          )}
                        </td>
                      )}
                    </tr>
                );
              }),
            ];
          })}
        </tbody>
      </table>
      </div>
      <GoalDetailPanel id={`qgoal-${active}`} open={!!open} goal={open?.goal} onClose={() => setActive(null)}
        description={open?.description} measure={open?.measure} editable={editable && openIsNew}
        onDescription={(v) => update(active!, { description: v })} onMeasure={(v) => update(active!, { measure: v })} />
    </div>
  );
}

// A Text goal is rated by the manager while approving; until then it has no actual.
function TextActual({ item, approved, rating = "", onRate }: {
  item: QuarterItem; approved: boolean; rating?: string; onRate?: Props["onRate"];
}) {
  if (approved) return <>{item.actual}%</>;
  if (!onRate || !item.name) return <span className="text-xs text-gray-500">Manager rates</span>;
  return (
    <span className="inline-flex items-center" onClick={(e) => e.stopPropagation()}>
      <input aria-label={`Rating for ${item.goal}`} type="number" inputMode="decimal" min={0} max={100} placeholder="0-100" value={rating}
        onChange={(e) => onRate(item.name!, e.target.value)}
        className={`${NUMBER_CLASS} w-14 ${rating && !isRated(rating) ? "border-st-rejected text-st-rejected" : ""}`} />%
    </span>
  );
}
