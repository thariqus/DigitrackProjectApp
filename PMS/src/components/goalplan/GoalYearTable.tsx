import { Fragment, useEffect, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import type { GoalPlan, QuarterItem } from "@/hooks/goalplan";
import { Num, uomLabel } from "./fields";
import { achievedTitle, achievement, quarterYtd } from "./QuarterGoalTable";
import { weighted } from "./ytd";

export const YEARLY = "Yearly goals";
const round = (n: number) => Math.round(n * 100) / 100;

interface Props {
  plan: GoalPlan;
  quarters: string[]; // the quarters that can be shown, in order
  itemsOf: (quarter: string) => QuarterItem[];
  initialTab?: string; // YEARLY or a quarter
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

// The year in one table: the yearly goals, then each quarter up to the chosen tab. A quarter shows
// Target, Actual and YTD %; its chevron opens the rest (Weightage, Achieved, YTD target and actual).
export default function GoalYearTable({ plan, quarters, itemsOf, initialTab = YEARLY }: Props) {
  const [tab, setTab] = useState(initialTab);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  useEffect(() => setTab(initialTab), [initialTab]);

  const shownQuarters = tab === YEARLY ? [] : quarters.slice(0, quarters.indexOf(tab) + 1);
  const rows = buildRows(plan, quarters.map((q) => [q, itemsOf(q)] as const));
  const isOpen = (q: string) => expanded.has(q);
  const colsOf = (q: string) => (isOpen(q) ? 7 : 3);
  const columnCount = 5 + shownQuarters.reduce((n, q) => n + colsOf(q), 0);
  const toggle = (q: string) =>
    setExpanded((set) => {
      const next = new Set(set);
      if (next.has(q)) next.delete(q);
      else next.add(q);
      return next;
    });

  const isHot = (q: string) => q === tab;
  const tint = (q: string) => (isHot(q) ? "bg-rose-50/70" : "");
  const groupStart = "border-l-2 border-l-gray-200";

  const score = (q: string) => {
    const items = rows.map((r) => r.byQuarter[q]).filter(Boolean);
    return {
      quarter: round(items.reduce((s, i) => s + weighted(achievement(i), i.weightage), 0)),
      ytd: round(items.reduce((s, i) => s + weighted(ytdOf(i).pct, i.weightage), 0)),
    };
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-3">
        <div role="tablist" className="flex gap-1 rounded-lg bg-gray-100 p-1 text-sm">
          {[YEARLY, ...quarters].map((name) => (
            <button key={name} type="button" role="tab" aria-selected={tab === name} onClick={() => setTab(name)}
              className={`rounded-md px-3 py-1 font-medium ${tab === name ? "bg-white text-[#972e26] shadow-theme-xs" : "text-gray-600 hover:text-gray-800"}`}>
              {name}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-3 text-[11px] text-gray-500">
          <span className="inline-flex items-center gap-1"><span className="size-2 rounded-full bg-st-approved" /> 100%+</span>
          <span className="inline-flex items-center gap-1"><span className="size-2 rounded-full bg-st-pending" /> 50-99%</span>
          <span className="inline-flex items-center gap-1"><span className="size-2 rounded-full bg-st-rejected" /> below 50%</span>
          <span className="border-l pl-3"><span className="font-semibold text-st-rejected">Red</span> = changed or added in a quarter</span>
        </div>
      </div>

      <div className="min-h-40 flex-1 overflow-auto rounded-lg border">
        <table className="w-full table-fixed border-separate border-spacing-0 text-sm tabular-nums goal-table"
          style={{ minWidth: 544 + shownQuarters.reduce((n, q) => n + colsOf(q) * 84, 0) }}>
          <thead className="sticky top-0 z-20 text-xs text-gray-600">
            <tr>
              {/* Goal, UOM and U/D stay fixed on the left while the quarters scroll. */}
              <th rowSpan={2} className={`${FIX_GOAL} z-30 border-b bg-gray-50 px-3 py-2 text-left align-bottom font-semibold text-gray-700`}>Goal</th>
              <th rowSpan={2} className={`${FIX_UOM} z-30 border-b bg-gray-50 px-1 py-2 text-center align-bottom font-medium`}>UOM</th>
              <th rowSpan={2} className={`${FIX_DIR} z-30 border-b border-r bg-gray-50 px-1 py-2 text-center align-bottom font-medium`}>U/D</th>
              <th colSpan={2} className="border-b bg-gray-50 px-3 py-2 text-left font-semibold text-gray-700">Yearly plan</th>
              {shownQuarters.map((q) => (
                <th key={q} colSpan={colsOf(q)}
                  className={`${groupStart} border-b px-2 py-1.5 text-left font-semibold ${isHot(q) ? "border-t-2 border-t-[#972e26] bg-rose-100 text-[#972e26]" : "bg-gray-50 text-gray-700"}`}>
                  <button type="button" onClick={() => toggle(q)} aria-expanded={isOpen(q)}
                    title={isOpen(q) ? `Show fewer ${q} columns` : `Show all ${q} columns`}
                    className="inline-flex items-center gap-1 rounded px-1 py-0.5 hover:bg-white/70">
                    {q}
                    {isOpen(q) ? <ChevronLeft className="size-3.5" /> : <ChevronRight className="size-3.5" />}
                  </button>
                </th>
              ))}
            </tr>
            <tr>
              <th className="w-24 border-b bg-gray-50 px-2 py-2 text-right font-medium">Weightage</th>
              <th className="w-24 border-b bg-gray-50 px-3 py-2 text-right font-medium">Target</th>
              {shownQuarters.map((q) => {
                const head = `border-b px-2 py-2 text-right font-medium ${isHot(q) ? "bg-rose-50 text-[#972e26]" : "bg-gray-50"}`;
                return (
                  <Fragment key={q}>
                    {isOpen(q) && <th className={`${groupStart} ${head}`}>Weightage</th>}
                    <th className={`${isOpen(q) ? "" : groupStart} ${head}`}>Target</th>
                    <th className={head}>Actual</th>
                    {isOpen(q) && (
                      <>
                        <th className={head}>Achieved</th>
                        <th className={head}>YTD target</th>
                        <th className={head}>YTD actual</th>
                      </>
                    )}
                    <th className={`${head} pr-3`}>YTD %</th>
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
                  <td colSpan={1 + shownQuarters.reduce((n, q) => n + colsOf(q), 0)} className="border-b bg-rose-50" />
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
                    {shownQuarters.map((q) => {
                      const item = row.byQuarter[q];
                      const text = item?.uom === "Text";
                      const ytd = item ? ytdOf(item) : undefined;
                      const base = `border-b px-2 py-2 text-right ${tint(q) || "group-hover:bg-gray-50"}`;
                      return (
                        <Fragment key={q}>
                          {isOpen(q) && (
                            <td className={`${groupStart} ${base}`}>{item ? <QuarterWeight value={item.weightage} yearly={row.weightage} /> : <Dash />}</td>
                          )}
                          <td className={`${isOpen(q) ? "" : groupStart} ${base}`}>{item && !text ? <Num value={item.target} /> : <Dash />}</td>
                          <td className={`${base} text-gray-800`}>{item ? <Num value={item.actual ?? 0} suffix={text ? "%" : ""} /> : <Dash />}</td>
                          {isOpen(q) && (
                            <>
                              <td className={base} title={item ? achievedTitle(item) : undefined}>{item ? `${round(achievement(item))}%` : <Dash />}</td>
                              <td className={`${base} text-gray-600`}>{ytd && !text ? <Num value={ytd.target} /> : <Dash />}</td>
                              <td className={`${base} text-gray-600`}>{ytd ? <Num value={ytd.actual} suffix={text ? "%" : ""} /> : <Dash />}</td>
                            </>
                          )}
                          <td className={`${base} pr-3`}>{ytd ? <Pct value={ytd.pct} /> : <Dash />}</td>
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
          <tfoot className="sticky bottom-0 z-20 text-sm text-gray-800">
            <tr>
              <td className={`${FIX_GOAL} z-30 border-t bg-gray-50 px-3 py-2 font-semibold`}>Total</td>
              <td className={`${FIX_UOM} z-30 border-t bg-gray-50`} />
              <td className={`${FIX_DIR} z-30 border-r border-t bg-gray-50`} />
              <td className="border-t bg-gray-50 px-2 py-2 text-right font-semibold">
                {round(plan.perspectives.reduce((s, p) => s + Number(p.weightage || 0), 0))}%
              </td>
              <td className="border-t bg-gray-50" />
              {shownQuarters.map((q) => {
                const s = score(q);
                return (
                  <td key={q} colSpan={colsOf(q)}
                    className={`${groupStart} border-t px-3 py-2 text-right text-xs text-gray-500 ${isHot(q) ? "bg-rose-100" : "bg-gray-50"}`}>
                    {q} score <span className="font-semibold text-gray-800">{s.quarter}</span>
                    <span className="mx-2 text-gray-300">|</span>
                    YTD score <span className="font-semibold text-gray-800">{s.ytd}</span> / 100
                  </td>
                );
              })}
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  );
}

// Year to date for a quarter's row: worked out from the earlier quarters when they came with it
// (an open quarter, not yet approved: an unrated Text goal counts only its earlier quarters,
// as on the server), otherwise as saved on approval.
function ytdOf(item: QuarterItem) {
  if (item.earlier_targets) return quarterYtd(item, false);
  return { target: Number(item.ytd_target ?? 0), actual: Number(item.ytd_actual ?? 0), pct: Number(item.ytd_pct ?? 0) };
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

// A % in the status colours: green at 100% or more, amber from 50%, red below.
function Pct({ value }: { value: number }) {
  const v = round(value);
  const tone = v >= 100 ? "bg-st-approved-soft text-st-approved" : v >= 50 ? "bg-st-pending-soft text-st-pending" : "bg-st-rejected-soft text-st-rejected";
  return <span className={`inline-block min-w-14 rounded px-1.5 py-0.5 text-right text-xs font-semibold ${tone}`}>{v}%</span>;
}

// One row per yearly goal, with its row in each quarter. Goals added in a quarter that are not in the
// yearly plan yet (an unsaved quarter) get their own row.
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
