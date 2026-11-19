import { useEffect, useState } from "react";
import { useSearchParams } from "react-router";
import { ChevronLeft, ChevronRight, Clock, User, Users } from "lucide-react";

import ConfirmationDialog from "@/components/ConfirmationDialog";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useMyTimesheet } from "@/hooks/timesheet";

import { MyTimesheet } from "./MyTimesheet";
import { TeamTimesheet } from "./TeamTimesheet";
import { currentMonth, monthLabel, shiftMonth } from "./utils";

type View = "mine" | "team";

/** Time Sheet page: the employee's own sheet, plus a read-only Team tab for project admins. */
const Timesheet = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const [month, setMonth] = useState(currentMonth);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [pendingMonth, setPendingMonth] = useState<string | null>(null);

  // Same query as MyTimesheet (shared cache): who the user is and which projects they administer.
  const { data: timesheet } = useMyTimesheet(month);
  const adminProjects = timesheet?.downloadable_projects ?? [];
  const isAdmin = adminProjects.length > 0;
  const view: View = isAdmin && searchParams.get("view") === "team" ? "team" : "mine";
  const isDirty = Object.keys(drafts).length > 0;
  const isCurrentMonth = month === currentMonth();

  // Warn before closing the tab with unsaved hours.
  useEffect(() => {
    if (!isDirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [isDirty]);

  const goToMonth = (target: string) => {
    if (isDirty) {
      setPendingMonth(target);
      return;
    }
    setMonth(target);
  };

  const setView = (next: View) =>
    setSearchParams(
      (params) => {
        if (next === "team") params.set("view", "team");
        else params.delete("view");
        return params;
      },
      { replace: true },
    );

  const tabs: { id: View; label: string; icon: typeof User }[] = [
    { id: "mine", label: "My Timesheet", icon: User },
    { id: "team", label: "Team", icon: Users },
  ];

  return (
    <div className="space-y-5 py-4">
      <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight">
            <Clock className="h-6 w-6 text-primary" />
            Time Sheet
          </h1>
          <p className="text-sm text-muted-foreground">
            {timesheet?.employee
              ? `${timesheet.employee.employee_name} · Emp ID ${timesheet.employee.emp_id}`
              : "Log the hours you work on each project, day by day."}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isAdmin && (
            <div className="flex items-center rounded-md bg-slate-100 p-1" role="tablist">
              {tabs.map(({ id, label, icon: Icon }) => (
                <button
                  key={id}
                  role="tab"
                  aria-selected={view === id}
                  onClick={() => setView(id)}
                  className={cn(
                    "flex h-8 items-center gap-1.5 rounded px-3 text-sm font-medium transition-colors",
                    view === id ? "bg-white text-primary shadow-sm" : "text-slate-600 hover:text-slate-900",
                  )}
                >
                  <Icon className="h-4 w-4" />
                  {label}
                  {id === "mine" && isDirty && (
                    <span className="h-1.5 w-1.5 rounded-full bg-amber-500" title="Unsaved changes" />
                  )}
                </button>
              ))}
            </div>
          )}

          <div className="flex items-center rounded-md border">
            <Button
              variant="ghost"
              size="icon"
              aria-label="Previous month"
              onClick={() => goToMonth(shiftMonth(month, -1))}
            >
              <ChevronLeft />
            </Button>
            <span className="min-w-[130px] text-center text-sm font-medium">{monthLabel(month)}</span>
            <Button
              variant="ghost"
              size="icon"
              aria-label="Next month"
              disabled={isCurrentMonth}
              onClick={() => goToMonth(shiftMonth(month, 1))}
            >
              <ChevronRight />
            </Button>
          </div>
        </div>
      </div>

      {view === "team" ? (
        <TeamTimesheet month={month} projects={adminProjects} />
      ) : (
        <MyTimesheet month={month} drafts={drafts} setDrafts={setDrafts} />
      )}

      <ConfirmationDialog
        open={pendingMonth !== null}
        onOpenChange={(open) => !open && setPendingMonth(null)}
        title="Discard unsaved hours?"
        message="You have hours that are not saved yet. Switching month will discard them."
        onConfirm={() => {
          setDrafts({});
          if (pendingMonth) setMonth(pendingMonth);
          setPendingMonth(null);
        }}
      />
    </div>
  );
};

export default Timesheet;
