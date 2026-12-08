import { Eye } from "lucide-react";
import { useGoalPreview } from "@/hooks/goalplan";
import GoalsDialog from "./GoalsDialog";
import GoalYearTable from "./GoalYearTable";

const QUARTERS = ["Q1", "Q2", "Q3", "Q4"];

interface Props {
  employeeCode: string | null; // null keeps the pop-up closed
  employeeName?: string;
  year?: string;
  onClose: () => void;
}

// Yearly Submission: the employee's year in one read-only table. It opens on the yearly goals;
// each quarter tab adds that quarter's columns.
export default function GoalPreviewDialog({ employeeCode, employeeName, year, onClose }: Props) {
  const { data, isLoading } = useGoalPreview(employeeCode, year);
  const plan = data?.plan.plan;
  // Only the quarters the employee has started.
  const quarters = QUARTERS.filter((q) => data?.quarters[q]?.name);

  return (
    <GoalsDialog open={!!employeeCode} onClose={onClose}
      title={`Goals · ${data?.employee_name || employeeName || employeeCode} ${year ?? ""}`}
      subtitle={plan && <>YTD score: <span className="font-semibold text-gray-800">{plan.yearly_score ?? 0}</span> / 100</>}>
      {isLoading ? (
        <p className="py-6 text-center text-sm text-gray-500">Loading goals...</p>
      ) : !plan ? (
        <p className="py-6 text-center text-sm text-gray-500">No yearly goal plan for {year}.</p>
      ) : (
        <GoalYearTable key={employeeCode ?? ""} plan={plan} quarters={quarters}
          itemsOf={(q) => data?.quarters[q]?.items ?? []} />
      )}
    </GoalsDialog>
  );
}

// Under an employee's name in the Yearly Submission lists: opens GoalPreviewDialog.
export function PreviewGoalsButton({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" onClick={onClick}
      className="mt-1 inline-flex items-center gap-1 text-[11px] font-medium text-[#972e26] hover:underline">
      <Eye className="size-3.5" /> Preview goals
    </button>
  );
}
