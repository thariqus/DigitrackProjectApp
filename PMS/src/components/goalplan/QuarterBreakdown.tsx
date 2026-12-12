import type { QuarterInfo } from "@/hooks/goalplan";
import StatusBadge from "./StatusBadge";

interface Props {
  quarters: QuarterInfo[];
  openQuarter?: string;
}

export default function QuarterBreakdown({ quarters, openQuarter }: Props) {
  return (
    <div className="grid grid-cols-2 gap-2">
      {quarters.map((q) => (
        <div key={q.quarter} className="flex flex-col gap-1 rounded-lg border px-3 py-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm font-semibold text-gray-800">{q.quarter}</span>
            <StatusBadge status={q.status} />
          </div>
          <span className="text-lg font-semibold text-gray-800">
            {q.quarter_score == null ? "-" : `${q.quarter_score}`}
          </span>
          <span className="text-xs text-gray-500">
            {q.quarter_score == null
              ? q.quarter === openQuarter
                ? "Open for review"
                : "Not open yet"
              : "Quarter score (weighted)"}
          </span>
        </div>
      ))}
    </div>
  );
}
