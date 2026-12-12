import type { ReactNode } from "react";
import { useCurrentPmsEmployee } from "@/hooks/auth";
import Notice from "./Notice";

// Yearly Goals and Q1-Q4 are only for employees on the goal plan. A Yearly Appraisal Employee
// (PMS Employees) has only the Yearly Submission.
export default function GoalPlanOnly({ children }: { children: ReactNode }) {
  const { data: employee, isLoading } = useCurrentPmsEmployee();
  if (isLoading) return null;
  if (employee?.yearly_appraisal_employee) {
    return (
      <Notice tone="info" title="Yearly Goals do not apply to you"
        message="You are a yearly appraisal employee: your manager rates you in the Yearly Submission. There are no yearly goals or quarterly reviews to fill in." />
    );
  }
  return <>{children}</>;
}
