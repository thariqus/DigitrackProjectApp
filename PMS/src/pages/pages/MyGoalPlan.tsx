import { useEffect, useState } from "react";
import { toast } from "sonner";
import { ArrowLeft, ArrowRight, Save, Send } from "lucide-react";
import Alert from "@/components/ui/alert/Alert";
import StatusBadge from "@/components/goalplan/StatusBadge";
import PerspectiveTable from "@/components/goalplan/PerspectiveTable";
import GoalTable from "@/components/goalplan/GoalTable";
import QuarterBreakdown from "@/components/goalplan/QuarterBreakdown";
import SendDialog from "@/components/goalplan/SendDialog";
import QuarterResultTable from "@/components/goalplan/QuarterResultTable";
import HistoryPanel, { HistoryButton } from "@/components/goalplan/HistoryPanel";
import EditButton from "@/components/goalplan/EditButton";
import { BTN_OUTLINE, BTN_PRIMARY, SelectBox } from "@/components/goalplan/fields";
import { saveMyPlan, sendPlanForApproval, useMyGoalPlan, type PlanGoal, type PlanPerspective } from "@/hooks/goalplan";

export default function MyGoalPlan() {
  const [year, setYear] = useState<string>();
  const { data, isLoading, refetch } = useMyGoalPlan(year);
  const [perspectives, setPerspectives] = useState<PlanPerspective[]>([]);
  const [goals, setGoals] = useState<PlanGoal[]>([]);
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);
  const [sendOpen, setSendOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  // A rejected plan opens read-only; the edit icon unlocks it for changes and sending again.
  const [editing, setEditing] = useState(false);
  // Step 1 sets the perspective weightage; "Goals →" moves to the goals table.
  const [view, setView] = useState<"perspectives" | "goals">("perspectives");
  // Goals view tab: the yearly plan, or one approved quarter's achievement.
  const [tab, setTab] = useState("Plan");

  // Every perspective is listed; the plan's saved weightage fills in where it has one.
  useEffect(() => {
    if (!data) return;
    const saved = data.plan?.perspectives ?? [];
    const names = [...data.perspective_options, ...saved.map((p) => p.perspective).filter((p) => !data.perspective_options.includes(p))];
    setPerspectives(names.map((name) => ({ perspective: name, weightage: saved.find((p) => p.perspective === name)?.weightage ?? 0 })));
    setGoals(data.plan?.goals ?? []);
    setComment(data.plan?.employee_comment ?? "");
    setTab("Plan");
    setEditing(false);
  }, [data]);

  if (isLoading || !data) return null;

  const plan = data.plan;
  const rejected = plan?.status === "Rejected";
  const editable = plan ? plan.editable && (!rejected || editing) : data.planning_open;
  const editButton = rejected && plan?.editable && !editing
    ? <EditButton label="Edit and send again" onClick={() => setEditing(true)} />
    : null;

  const blockers = sendBlockers(perspectives, goals);
  const approvedQuarters = data.quarters.filter((q) => q.status === "Approved");
  const shownQuarter = approvedQuarters.find((q) => q.quarter === tab);
  // Goals can be filled only once the perspective weightage is complete.
  const perspectivesDone = perspectives.reduce((sum, p) => sum + Number(p.weightage || 0), 0) === 100;

  const save = async (employeeComment = comment) => {
    // Perspectives without weightage are not part of the plan.
    const used = perspectives.filter((p) => Number(p.weightage) > 0 || goals.some((g) => g.perspective === p.perspective));
    const name = await saveMyPlan({ year: data.year, perspectives: used, goals, employee_comment: employeeComment });
    await refetch();
    return name;
  };

  // The action may return the new status (e.g. "Approved" when auto-approve is on for testing).
  const run = async (action: () => Promise<unknown>, done: string) => {
    setBusy(true);
    try {
      const result = await action();
      toast.success(result === "Approved" ? "Approved" : done);
    } catch {
      // The API client already shows the server's message.
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex w-full flex-col [contain:inline-size] lg:h-[calc(100dvh-5rem)]">
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border bg-white">
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b bg-rose-50/70 px-4 py-3">
          <div className="min-w-0">
            <div className="flex items-center gap-3">
              <h1 className="text-lg font-semibold text-gray-800">Yearly Goals</h1>
              {data.years.length > 1 ? (
                <SelectBox aria-label="Year" className="min-w-32 font-medium" value={data.year} onChange={(e) => setYear(e.target.value)}>
                  {data.years.map((y) => <option key={y} value={y}>{y}</option>)}
                </SelectBox>
              ) : (
                <span className="text-lg font-semibold text-gray-800">{data.year}</span>
              )}
              <StatusBadge status={plan?.status ?? "Not Started"} />
            </div>
            <p className="mt-0.5 text-xs text-gray-500">
              {plan?.manager_name ? `Reporting manager: ${plan.manager_name}` : "Set your perspectives and goals, then send them for approval."}
            </p>
          </div>
          <div className="flex items-center gap-2">
            {editable && (
              <>
                <button type="button" className={BTN_OUTLINE} disabled={busy} onClick={() => run(() => save(), "Saved")}>
                  <Save className="size-4" /> Save draft
                </button>
                <button type="button" className={BTN_PRIMARY} disabled={busy || blockers.length > 0}
                  title={blockers.length ? blockers.join("\n") : undefined}
                  onClick={() => setSendOpen(true)}>
                  <Send className="size-4" /> Send for approval
                </button>
              </>
            )}
            {plan && <HistoryButton onClick={() => setHistoryOpen(true)} />}
          </div>
        </div>

        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4">
          {!plan && !data.planning_open && (
            <Alert variant="info" title="Goal planning is not open" message="You can create your yearly goals once HR opens planning." />
          )}
          {editable && blockers.length > 0 && (
            <div className="rounded-md border border-gray-200 bg-gray-50 px-3 py-2 text-xs text-gray-600">
              <span className="font-medium text-gray-700">To send for approval: </span>{blockers.join(" · ")}
            </div>
          )}
          {plan?.status === "Rejected" && (
            <Alert variant="error" title="Rejected by your manager"
              message={`${plan.manager_comment || "Please revise and send again."}${editing ? "" : " Use the edit icon to make changes."}`} />
          )}
          {plan?.status === "Pending Approval" && (
            <Alert variant="warning" title="Waiting for approval" message="Your manager is reviewing this plan. It can't be changed now." />
          )}


          {view === "perspectives" ? (
            // Step 1: perspective weightage (and the Q1-Q4 breakdown once approved).
            <section className="flex shrink-0 flex-col gap-4">
              <div className="flex flex-wrap items-start gap-4">
                <div className="flex min-w-0 flex-[1_1_360px] max-w-xl flex-col gap-1.5">
                  <div className="flex items-center gap-1">
                    <h2 className="font-semibold text-gray-800">Perspective weightage</h2>
                    {editButton}
                  </div>
                  <PerspectiveTable perspectives={perspectives} goals={goals} editable={editable} onChange={setPerspectives} />
                </div>
                {plan?.status === "Approved" && (
                  <div className="flex min-w-0 flex-[1_1_360px] flex-col gap-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <h2 className="font-semibold text-gray-800">Quarterly breakdown</h2>
                      <span className="text-xs text-gray-600">
                        Yearly score so far: <span className="font-semibold text-gray-800">{plan.yearly_score ?? 0}</span> / 100
                      </span>
                    </div>
                    <QuarterBreakdown quarters={data.quarters} openQuarter={data.open_quarter} />
                  </div>
                )}
              </div>
              <div className="flex items-center gap-3">
                <button type="button" className={BTN_PRIMARY} onClick={() => setView("goals")}>
                  Goals <ArrowRight className="size-4" />
                </button>
                <span className="text-xs text-gray-500">
                  {goals.length} {goals.length === 1 ? "goal" : "goals"}
                  {editable && !perspectivesDone && " · fill the perspective weightage to 100% to add goals"}
                </span>
              </div>
            </section>
          ) : (
            // Step 2: the goals table, with the full height.
            <section className="flex min-h-0 flex-1 flex-col gap-3">
              <div className="flex shrink-0 items-center justify-between gap-3">
                <button type="button" className="inline-flex items-center gap-1 text-sm font-medium text-[#972e26] hover:underline"
                  onClick={() => setView("perspectives")}>
                  <ArrowLeft className="size-4" /> Perspectives
                </button>
                {approvedQuarters.length > 0 ? (
                  // Sub-tabs: the plan, then each approved quarter with what was achieved.
                  <div role="tablist" className="flex gap-1 rounded-lg bg-gray-100 p-1 text-sm">
                    {["Plan", ...approvedQuarters.map((q) => q.quarter)].map((name) => (
                      <button key={name} type="button" role="tab" aria-selected={tab === name} onClick={() => setTab(name)}
                        className={`rounded-md px-3 py-1 font-medium ${tab === name ? "bg-white text-[#972e26] shadow-theme-xs" : "text-gray-600 hover:text-gray-800"}`}>
                        {name === "Plan" ? "Yearly plan" : name}
                      </button>
                    ))}
                  </div>
                ) : (
                  <div className="flex items-center gap-1">
                    <h2 className="font-semibold text-gray-800">Goals</h2>
                    {editButton}
                  </div>
                )}
              </div>
              {editable && !perspectivesDone && (
                <div className="shrink-0 rounded-md border border-warning-200 bg-warning-50 px-3 py-2 text-xs text-warning-700">
                  Fill the perspective weightage to 100% before adding or editing goals.
                </div>
              )}
              {shownQuarter ? (
                <QuarterResultTable quarter={shownQuarter} perspectives={perspectives} />
              ) : (
                <GoalTable goals={goals} perspectives={perspectives} editable={editable && perspectivesDone} onChange={setGoals} />
              )}
            </section>
          )}
        </div>
      </div>

      <HistoryPanel open={historyOpen} onClose={() => setHistoryOpen(false)} doctype="JH Goal Plan"
        name={plan?.name} title={`Yearly Goals ${data.year}`} />

      <SendDialog
        open={sendOpen}
        initialComment={comment}
        busy={busy}
        onClose={() => setSendOpen(false)}
        onSend={(text) => {
          setComment(text);
          run(async () => {
            const status = await sendPlanForApproval(await save(text));
            setSendOpen(false);
            await refetch();
            return status;
          }, "Sent for approval");
        }}
      />
    </div>
  );
}

// Why the plan can't be sent yet; empty when it can.
function sendBlockers(perspectives: PlanPerspective[], goals: PlanGoal[]) {
  const reasons: string[] = [];
  const total = perspectives.reduce((sum, p) => sum + Number(p.weightage || 0), 0);
  if (total !== 100) reasons.push(`perspective weightage is ${total}%, needs 100%`);
  for (const p of perspectives) {
    const goalsTotal = goals.filter((g) => g.perspective === p.perspective).reduce((sum, g) => sum + Number(g.weightage || 0), 0);
    if (goalsTotal !== Number(p.weightage || 0)) reasons.push(`${p.perspective} goals are ${goalsTotal}% of ${p.weightage}%`);
  }
  if (!goals.length) reasons.push("add at least one goal");
  if (goals.some((g) => !g.goal.trim())) reasons.push("every goal needs a name");
  return reasons;
}
