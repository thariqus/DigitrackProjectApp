import type { ReactNode } from "react";
import { useCurrentPmsEmployee } from "@/hooks/auth";
import Notice from "./Notice";

// Yearly Goals and Q1-Q4 are only for PMS employees on the goal plan. A Yearly Appraisal Employee
// (PMS Employees) has only the Yearly Submission.
export default function GoalPlanOnly({ children }: { children: ReactNode }) {
  const { data: employee, isLoading } = useCurrentPmsEmployee();
  if (isLoading) return null;
  // No PMS Employees record, or PMS Employee not ticked: the server refuses these pages too.
  if (!employee?.pms_employee) {
    return (
      <Notice tone="info" title="You don't have access to Yearly Goals"
        message="Yearly Goals and Q1-Q4 are for PMS employees. If you should have them, ask HR to add you in PMS Employees." />
    );
  }
  if (employee?.yearly_appraisal_employee) {
    return (
      <Notice tone="info" title="Yearly Goals do not apply to you"
        message="You are a yearly appraisal employee: your manager rates you in the Yearly Submission. There are no yearly goals or quarterly reviews to fill in." />
    );
  }
  return <>{children}</>;
}
