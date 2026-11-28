import type { PlanPerspective } from "@/hooks/goalplan";
import { NumberInput } from "./fields";

interface Props {
  perspectives: PlanPerspective[];
  goals: { perspective: string; weightage: number }[]; // yearly goals or a quarter's goals
  editable: boolean;
  onChange: (rows: PlanPerspective[]) => void;
}

// Every perspective is listed; one with no weightage is simply not used.
export default function PerspectiveTable({ perspectives, goals, editable, onChange }: Props) {
  const total = perspectives.reduce((sum, p) => sum + Number(p.weightage || 0), 0);
  const update = (index: number, weightage: number) =>
    onChange(perspectives.map((row, i) => (i === index ? { ...row, weightage } : row)));

  return (
    <div className="w-full overflow-x-auto rounded-lg border">
      <table className="w-full text-sm">
        <thead className="border-b bg-gray-50 text-xs text-gray-600">
          <tr>
            <th className="px-3 py-2 text-left">Perspective</th>
            <th className="px-3 py-2 text-right w-28">Weightage %</th>
            <th className="px-3 py-2 text-right w-32">Goals total %</th>
          </tr>
        </thead>
        <tbody>
          {perspectives.map((row, i) => {
            const goalsTotal = goals
              .filter((g) => g.perspective === row.perspective)
              .reduce((sum, g) => sum + Number(g.weightage || 0), 0);
            const used = Number(row.weightage || 0) > 0;
            const matches = goalsTotal === Number(row.weightage || 0);
            return (
              <tr key={row.perspective} className="border-b">
                <td className={`px-3 py-1 ${used ? "text-gray-800" : "text-gray-400"}`}>{row.perspective}</td>
                <td className="px-3 py-1 text-right">
                  {editable ? (
                    // At 100% the unused perspectives are locked; lower another one first.
                    <NumberInput label={`Weightage for ${row.perspective}`} value={row.weightage} onChange={(v) => update(i, v)}
                      disabled={total >= 100 && !used} className="w-12" quiet />
                  ) : (
                    row.weightage
                  )}
                </td>
                <td className={`px-3 py-1 text-right font-medium ${!used ? "text-gray-400" : matches ? "text-success-600" : "text-error-600"}`}>
                  {used ? `${goalsTotal} / ${row.weightage}` : "-"}
                </td>
              </tr>
            );
          })}
        </tbody>
        <tfoot className="border-t bg-gray-50">
          <tr>
            <td className="px-3 py-2 text-xs font-medium text-gray-700">Grand total (must be 100%)</td>
            <td className={`px-3 py-2 text-right font-semibold ${total === 100 ? "text-success-600" : "text-error-600"}`}>{total}%</td>
            <td />
          </tr>
        </tfoot>
      </table>
    </div>
  );
}
