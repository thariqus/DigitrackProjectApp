import { Fragment, useState } from "react";
import type { PlanPerspective, QuarterInfo } from "@/hooks/goalplan";
import { AddedTag, GoalDetailRow, GoalNameCell } from "./GoalCells";
import GoalAttachment from "./GoalAttachment";

interface Props {
  quarter: QuarterInfo;
  perspectives: PlanPerspective[];
}

const COLUMNS = 9;

// An approved quarter, read-only: target, actual and what was achieved per goal.
export default function QuarterResultTable({ quarter, perspectives }: Props) {
  const items = quarter.items ?? [];
  const [active, setActive] = useState<number | null>(null);

  return (
    <div className="min-h-40 w-full flex-1 overflow-auto rounded-lg border">
      <table className="w-full min-w-[900px] table-fixed text-sm">
        <thead className="sticky top-0 z-10 border-b bg-gray-50 text-xs text-gray-600">
          <tr>
            <th className="w-1/4 px-3 py-3 text-left">Goal</th>
            <th className="w-28 px-1 py-3 text-center">UOM</th>
            <th className="px-1 py-3 text-center">U/D</th>
            <th className="px-1 py-3 text-right leading-tight">Weightage %</th>
            <th className="px-1 py-3 text-right leading-tight">{quarter.quarter} target</th>
            <th className="px-1 py-3 text-right leading-tight">Actual</th>
            <th className="px-1 py-3 text-right leading-tight">Achievement</th>
            <th className="px-1 py-3 text-right leading-tight">YTD %</th>
            <th className="px-3 py-3 text-right leading-tight">Score</th>
          </tr>
        </thead>
        <tbody>
          {perspectives.map((p) => {
            const rows = items.map((item, index) => ({ item, index })).filter((r) => r.item.perspective === p.perspective);
            if (!rows.length) return null;
            const score = rows.reduce((sum, r) => sum + Number(r.item.weighted_score || 0), 0);
            return [
              <tr key={`${p.perspective}-head`} className="border-b bg-rose-50/60">
                <td colSpan={COLUMNS - 1} className="px-3 py-2 text-xs">
                  <span className="font-semibold text-gray-800">{p.perspective}</span>
                  <span className="text-gray-500"> · {p.weightage}%</span>
                </td>
                <td className="px-3 py-2 text-right text-xs font-semibold text-gray-800">{round(score)}</td>
              </tr>,
              ...rows.map(({ item, index }) => (
                <Fragment key={index}>
                  <tr className={`align-top cursor-pointer ${active === index ? "" : "border-b"}`} onClick={() => setActive(index)}>
                    <GoalNameCell label="Goal" value={item.goal} editable={false} expanded={active === index}
                      onToggle={() => setActive(active === index ? null : index)} onChange={() => {}}>
                      {item.added_in && <AddedTag quarter={item.added_in} />}
                    </GoalNameCell>
                    <td className="px-1 py-2 text-center">{item.uom || "-"}</td>
                    <td className="px-1 py-2 text-center">{item.direction}</td>
                    <td className="px-1 py-2 text-right">{item.weightage}%</td>
                    <td className="px-1 py-2 text-right">{item.uom === "Text" ? "-" : item.target}</td>
                    <td className="px-1 py-2 text-right">{item.actual}{item.uom === "Text" && "%"}</td>
                    <td className="px-1 py-2 text-right font-medium">{item.achievement_pct ?? 0}%</td>
                    <td className="px-1 py-2 text-right text-gray-600">{item.ytd_pct ?? 0}%</td>
                    <td className="px-3 py-2 text-right">{item.weighted_score ?? 0}</td>
                  </tr>
                  {active === index && (
                    <GoalDetailRow id={`rgoal-${index}`} columns={COLUMNS} description={item.description} measure={item.measure}
                      editable={false} onDescription={() => {}} onMeasure={() => {}} support={item.support_required} onSupport={() => {}}>
                      <GoalAttachment id={`rgoal-${index}-doc`} url={item.attachment} editable={false} onChange={() => {}} />
                    </GoalDetailRow>
                  )}
                </Fragment>
              )),
            ];
          })}
          {!items.length && (
            <tr><td colSpan={COLUMNS} className="p-6 text-center text-gray-500">No goals in this quarter</td></tr>
          )}
        </tbody>
        <tfoot className="sticky bottom-0 border-t bg-gray-50 text-sm">
          <tr>
            <td colSpan={COLUMNS - 1} className="px-3 py-2 font-semibold text-gray-800">{quarter.quarter} score</td>
            <td className="px-3 py-2 text-right font-semibold text-gray-800">{quarter.quarter_score ?? 0}</td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

const round = (n: number) => Math.round(n * 100) / 100;
