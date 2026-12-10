import type { PlanPerspective } from "@/hooks/goalplan";
import { sumWeight } from "./weightage";

interface Props {
  perspectives: PlanPerspective[];
}

// Read-only: a perspective's weightage comes from its goals.
// In a quarter it is fixed; the goal table shows how much of it the goals use.
export default function PerspectiveTable({ perspectives }: Props) {
  const total = sumWeight(perspectives);

  return (
    <div className="w-full overflow-x-auto rounded-lg border">
      <table className="w-full text-sm">
        <thead className="border-b bg-gray-50 text-xs text-gray-600">
          <tr>
            <th className="px-3 py-2 text-left">Perspective</th>
            <th className="px-3 py-2 text-right w-28">Weightage</th>
          </tr>
        </thead>
        <tbody>
          {perspectives.map((row) => {
            const weightage = Number(row.weightage || 0);
            return (
              <tr key={row.perspective} className="border-b">
                <td className={`px-3 py-2 ${weightage ? "text-gray-800" : "text-gray-400"}`}>{row.perspective}</td>
                <td className={`px-3 py-2 text-right ${weightage ? "font-medium text-gray-800" : "text-gray-400"}`}>{weightage}%</td>
              </tr>
            );
          })}
        </tbody>
        <tfoot className="border-t bg-gray-50">
          <tr>
            <td className="px-3 py-2 text-xs font-medium text-gray-700">Total (must be 100%)</td>
            <td className={`px-3 py-2 text-right font-semibold ${total === 100 ? "text-st-approved" : "text-st-rejected"}`}>{total}%</td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}
