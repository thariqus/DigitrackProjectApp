import { Fragment, useEffect, useState } from "react";
import type { GoalPlan, QuarterInfo, QuarterItem } from "@/hooks/goalplan";
import GoalsDialog from "./GoalsDialog";
import { Num, uomLabel } from "./fields";
import { achievedTitle, achievement } from "./QuarterGoalTable";
import { weighted } from "./ytd";
import StatusDot from "./StatusDot";

const QUARTERS = ["Q1", "Q2", "Q3", "Q4"] as const;
const YEARLY = "Yearly goals";
const round = (n: number) => Math.round(n * 100) / 100;

interface Props {
  open: boolean;
  onClose: () => void;
  plan: GoalPlan;
  quarters: QuarterInfo[]; // from the yearly plan: approved quarters carry their goals
  currentQuarter: string; // the quarter page this opens from
  currentItems: QuarterItem[]; // that quarter as it is on screen, saved or not
}

interface Row {
  key: string;
  perspective: string;
  goal: string;
  uom?: QuarterItem["uom"];
  direction: "U" | "D";
  weightage?: number; // yearly
  yearlyTarget?: number;
  addedIn?: string | null; // quarter the goal was added in; empty for goals of the approved yearly plan
  byQuarter: Record<string, QuarterItem>;
}

// One table for the year so far: the yearly goals, then each quarter's columns up to the chosen tab.
// The chosen quarter's columns are highlighted.
export default function QuarterReviewDialog({ open, onClose, plan, quarters, currentQuarter, currentItems }: Props) {
  // Approved quarters before this one, and this one.
  const shown = QUARTERS.slice(0, QUARTERS.indexOf(currentQuarter as (typeof QUARTERS)[number]) + 1);
  const [tab, setTab] = useState<string>(currentQuarter);
  useEffect(() => { if (open) setTab(currentQuarter); }, [open, currentQuarter]);

  const itemsOf = (q: string) => (q === currentQuarter ? currentItems : quarters.find((x) => x.quarter === q)?.items ?? []);
  const statusOf = (q: string) => quarters.find((x) => x.quarter === q)?.status ?? "Not Started";
  const columnsUpTo = tab === YEARLY ? [] : shown.slice(0, shown.indexOf(tab as (typeof QUARTERS)[number]) + 1);
  const rows = buildRows(plan, shown.map((q) => [q, itemsOf(q)] as const));
  // The chosen quarter also shows Achieved; the others show Weightage, Target and Actual.
  const colsOf = (q: string) => (q === tab ? 4 : 3);
  const columnCount = 5 + columnsUpTo.reduce((n, q) => n + colsOf(q), 0);

  // The chosen quarter stands out; the others stay plain.
  const isHot = (q: string) => q === tab;
  const cell = (q: string) => (isHot(q) ? "bg-rose-50/80" : "");
  const groupStart = "border-l-2 border-l-gray-200";

  // Weightage and weighted score of a set of quarter rows.
  const totals = (items: QuarterItem[]) => ({
    weight: round(items.reduce((s, i) => s + Number(i.weightage || 0), 0)),
    score: round(items.reduce((s, i) => s + weighted(achievement(i), i.weightage), 0)),
  });
  const quarterRows = (q: string, perspective?: string) =>
    rows.filter((r) => !perspective || r.perspective === perspective).map((r) => r.byQuarter[q]).filter(Boolean);

  return (
    <GoalsDialog open={open} onClose={onClose} title={`Review · ${currentQuarter}`}
      subtitle="Your yearly goals and every quarter so far, in one table. Choose a quarter to add its columns.">
      <div className="flex min-h-0 flex-1 flex-col gap-3">
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-3">
          <div role="tablist" className="flex gap-1 rounded-lg bg-gray-100 p-1 text-sm">
            {[YEARLY, ...shown].map((name) => (
              <button key={name} type="button" role="tab" aria-selected={tab === name} onClick={() => setTab(name)}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1 font-medium ${tab === name ? "bg-white text-[#972e26] shadow-theme-xs" : "text-gray-600 hover:text-gray-800"}`}>
                {name !== YEARLY && <StatusDot status={statusOf(name)} />}
                {name}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-3 text-[11px] text-gray-500">
            <span className="inline-flex items-center gap-1"><span className="size-2 rounded-full bg-st-approved" /> 100% or more</span>
            <span className="inline-flex items-center gap-1"><span className="size-2 rounded-full bg-st-pending" /> 50-99%</span>
            <span className="inline-flex items-center gap-1"><span className="size-2 rounded-full bg-st-rejected" /> below 50%</span>
            <span className="inline-flex items-center gap-1 border-l pl-3"><span className="font-semibold text-st-rejected">Red</span> weightage or goal: changed or added in a quarter</span>
          </div>
        </div>

        <div className="min-h-40 flex-1 overflow-auto rounded-lg border">
          <table className="w-full table-fixed border-separate border-spacing-0 text-sm tabular-nums goal-table" style={{ minWidth: 560 + columnsUpTo.reduce((n, q) => n + colsOf(q) * 85, 0) }}>
            <thead className="sticky top-0 z-20 text-xs text-gray-600">
              <tr>
                {/* Goal, UOM and U/D stay fixed on the left while the quarters scroll. */}
                <th rowSpan={2} className={`${FIX_GOAL} z-30 border-b bg-gray-50 px-3 py-2 text-left align-bottom font-semibold text-gray-700`}>Goal</th>
                <th rowSpan={2} className={`${FIX_UOM} z-30 border-b bg-gray-50 px-1 py-2 text-center align-bottom font-medium`}>UOM</th>
                <th rowSpan={2} className={`${FIX_DIR} z-30 border-b border-r bg-gray-50 px-1 py-2 text-center align-bottom font-medium`}>U/D</th>
                <th colSpan={2} className="border-b bg-gray-50 px-3 py-2 text-left font-semibold text-gray-700">Yearly plan</th>
                {columnsUpTo.map((q) => (
                  <th key={q} colSpan={colsOf(q)}
                    className={`${groupStart} border-b px-3 py-2 text-left font-semibold ${isHot(q) ? "border-t-2 border-t-[#972e26] bg-rose-100 text-[#972e26]" : "bg-gray-50 text-gray-700"}`}>
                    <span className="inline-flex items-center gap-1.5"><StatusDot status={statusOf(q)} />{q}</span>
                  </th>
                ))}
              </tr>
              <tr>
                <th className="w-24 border-b bg-gray-50 px-2 py-2 text-right font-medium">Weightage</th>
                <th className="w-24 border-b bg-gray-50 px-3 py-2 text-right font-medium">Target</th>
                {columnsUpTo.map((q) => {
                  const head = `border-b px-2 py-2 text-right font-medium ${isHot(q) ? "bg-rose-50 text-[#972e26]" : "bg-gray-50"}`;
                  return (
                    <Fragment key={q}>
                      <th className={`${groupStart} ${head}`}>Weightage</th>
                      <th className={head}>Target</th>
                      <th className={head}>Actual</th>
                      {isHot(q) && <th className={`${head} pr-3`}>Achieved</th>}
                    </Fragment>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {plan.perspectives.map(({ perspective, weightage }) => {
                const group = rows.filter((r) => r.perspective === perspective);
                if (!group.length) return null;
                return [
                  <tr key={`${perspective}-head`}>
                    <td className={`${FIX_GOAL} z-10 border-b bg-rose-50 px-3 py-1.5 text-xs font-semibold text-gray-800`}>{perspective}</td>
                    <td className={`${FIX_UOM} z-10 border-b bg-rose-50`} />
                    <td className={`${FIX_DIR} z-10 border-b border-r bg-rose-50`} />
                    <td className="border-b bg-rose-50 px-2 py-1.5 text-right text-xs font-semibold text-gray-700">{Number(weightage)}%</td>
                    <td className="border-b bg-rose-50" />
                    {columnsUpTo.map((q) => {
                      const t = totals(quarterRows(q, perspective));
                      return (
                        <Fragment key={q}>
                          {/* The perspective % is fixed by the yearly plan in every quarter; only its goals' weightage moves. */}
                          <td className={`${groupStart} border-b bg-rose-50 px-2 py-1.5 text-right text-xs font-semibold text-gray-700`}
                            title={t.weight !== Number(weightage) ? `Goals total ${t.weight}%` : undefined}>
                            {Number(weightage)}%
                            {t.weight !== Number(weightage) && <span className="ml-1 font-medium text-st-rejected">({t.weight}%)</span>}
                          </td>
                          <td colSpan={2} className="border-b bg-rose-50" />
                          {isHot(q) && (
                            <td className="border-b bg-rose-50 px-2 py-1.5 pr-3 text-right text-xs text-gray-600" title="Perspective score: the weighted scores of its goals added up (achievement × goal weightage)">
                              <span className="font-semibold text-gray-800">{t.score}</span> pts
                            </td>
                          )}
                        </Fragment>
                      );
                    })}
                  </tr>,
                  ...group.map((row) => (
                    <tr key={row.key} className="group align-top">
                      <td className={`${FIX_GOAL} z-10 border-b bg-white px-3 py-2 break-words text-gray-800 group-hover:bg-gray-50`}>
                        <span className={row.addedIn ? "font-medium text-st-rejected" : ""}>{row.goal || <Dash />}</span>
                        {row.addedIn && (
                          <span className="ml-1.5 inline-block rounded bg-st-rejected-soft px-1.5 py-0.5 align-middle text-[11px] font-medium text-st-rejected">
                            Added in {row.addedIn}
                          </span>
                        )}
                      </td>
                      <td className={`${FIX_UOM} z-10 border-b bg-white px-1 py-2 text-center text-gray-600 group-hover:bg-gray-50`}>{uomLabel(row.uom)}</td>
                      <td className={`${FIX_DIR} z-10 border-b border-r bg-white px-1 py-2 text-center text-gray-600 group-hover:bg-gray-50`}>{row.direction}</td>
                      <td className="border-b px-2 py-2 text-right group-hover:bg-gray-50">{row.weightage == null ? <Dash /> : `${row.weightage}%`}</td>
                      <td className="border-b px-3 py-2 text-right font-medium text-gray-800 group-hover:bg-gray-50">
                        {row.uom === "Text" || row.yearlyTarget == null ? <Dash /> : <Num value={row.yearlyTarget} />}
                      </td>
                      {columnsUpTo.map((q) => {
                        const item = row.byQuarter[q];
                        const text = item?.uom === "Text";
                        const base = `border-b px-2 py-2 text-right ${cell(q) || "group-hover:bg-gray-50"}`;
                        return (
                          <Fragment key={q}>
                            <td className={`${groupStart} ${base}`}>{item ? <QuarterWeight value={item.weightage} yearly={row.weightage} /> : <Dash />}</td>
                            <td className={base}>{item && !text ? <Num value={item.target} /> : <Dash />}</td>
                            <td className={`${base} text-gray-800`}>{item ? <Num value={item.actual ?? 0} suffix={text ? "%" : ""} /> : <Dash />}</td>
                            {isHot(q) && <td className={`${base} pr-3`}>{item ? <Achieved pct={achievement(item)} title={achievedTitle(item)} /> : <Dash />}</td>}
                          </Fragment>
                        );
                      })}
                    </tr>
                  )),
                ];
              })}
              {rows.length === 0 && (
                <tr><td colSpan={columnCount} className="p-6 text-center text-gray-500">No goals yet</td></tr>
              )}
            </tbody>
            <tfoot className="sticky bottom-0 z-20 text-sm font-semibold text-gray-800">
              <tr>
                <td className={`${FIX_GOAL} z-30 border-t bg-gray-50 px-3 py-2`}>Total</td>
                <td className={`${FIX_UOM} z-30 border-t bg-gray-50`} />
                <td className={`${FIX_DIR} z-30 border-r border-t bg-gray-50`} />
                <td className="border-t bg-gray-50 px-2 py-2 text-right">{round(plan.perspectives.reduce((s, p) => s + Number(p.weightage || 0), 0))}%</td>
                <td className="border-t bg-gray-50" />
                {columnsUpTo.map((q) => {
                  const t = totals(quarterRows(q));
                  const bg = isHot(q) ? "bg-rose-100 text-[#972e26]" : "bg-gray-50";
                  return (
                    <Fragment key={q}>
                      <td className={`${groupStart} border-t px-2 py-2 text-right ${bg}`}>{t.weight}%</td>
                      {isHot(q) ? (
                        <>
                          <td colSpan={2} className={`border-t px-2 py-2 text-right text-xs font-medium text-gray-500 ${bg}`}>{q} score</td>
                          <td className={`border-t px-2 py-2 pr-3 text-right ${bg}`}>{t.score} <span className="text-xs font-normal text-gray-500">/ 100</span></td>
                        </>
                      ) : (
                        <td colSpan={2} className={`border-t px-2 py-2 text-right text-xs font-normal text-gray-500 ${bg}`}>
                          score <span className="font-semibold text-gray-800">{t.score}</span>
                        </td>
                      )}
                    </Fragment>
                  );
                })}
              </tr>
            </tfoot>
          </table>
        </div>
      </div>
    </GoalsDialog>
  );
}

// Fixed columns on the left: Goal 240px, UOM 64px, U/D 48px.
const FIX_GOAL = "sticky left-0 w-60";
const FIX_UOM = "sticky left-60 w-16";
const FIX_DIR = "sticky left-[19rem] w-12";

// A quarter's goal weightage; red when it differs from the yearly plan (or the goal is new this year).
function QuarterWeight({ value, yearly }: { value: number; yearly?: number }) {
  const changed = yearly == null || Number(value) !== Number(yearly);
  return (
    <span className={changed ? "font-semibold text-st-rejected" : ""} title={changed ? `Yearly plan: ${yearly ?? "-"}%` : undefined}>
      {value}%
    </span>
  );
}

const Dash = () => <span className="text-gray-300">-</span>;

// Achievement in the status colours: green at 100% or more, amber from 50%, red below.
function Achieved({ pct, title }: { pct: number; title?: string }) {
  const value = round(pct);
  const tone = value >= 100 ? "bg-st-approved-soft text-st-approved" : value >= 50 ? "bg-st-pending-soft text-st-pending" : "bg-st-rejected-soft text-st-rejected";
  return <span title={title} className={`inline-block min-w-14 cursor-help rounded px-1.5 py-0.5 text-right text-xs font-semibold ${tone}`}>{value}%</span>;
}

// One row per yearly goal, with its row in each quarter. Goals added in a quarter that are not in the
// yearly plan yet (this quarter, unsaved) get their own row.
function buildRows(plan: GoalPlan, quarterItems: (readonly [string, QuarterItem[]])[]): Row[] {
  const rows: Row[] = plan.goals.map((g, i) => ({
    key: g.name ?? `goal-${i}`, perspective: g.perspective, goal: g.goal, uom: g.uom, direction: g.direction,
    weightage: g.weightage, yearlyTarget: g.yearly_target, addedIn: g.added_in, byQuarter: {},
  }));
  const byName = new Map(rows.map((r) => [r.key, r]));
  for (const [quarter, items] of quarterItems) {
    items.forEach((item, i) => {
      let row = item.plan_item ? byName.get(item.plan_item) : undefined;
      if (!row) {
        row = { key: `${quarter}-new-${i}`, perspective: item.perspective, goal: item.goal, uom: item.uom, direction: item.direction, addedIn: quarter, byQuarter: {} };
        rows.push(row);
      }
      row.byQuarter[quarter] = item;
    });
  }
  return rows;
}
