import { useEffect, useState } from "react";
import { toast } from "sonner";
import { ArrowLeft, ArrowRight, MessageSquareText, Save, Send } from "lucide-react";
import Notice from "@/components/goalplan/Notice";
import StatusBadge from "@/components/goalplan/StatusBadge";
import AddPerspective from "@/components/goalplan/AddPerspective";
import PerspectiveTable from "@/components/goalplan/PerspectiveTable";
import GoalTable, { yearFromQuarters } from "@/components/goalplan/GoalTable";
import QuarterBreakdown from "@/components/goalplan/QuarterBreakdown";
import SendDialog from "@/components/goalplan/SendDialog";
import QuarterResultTable from "@/components/goalplan/QuarterResultTable";
import GoalsDialog from "@/components/goalplan/GoalsDialog";
import HistoryPanel, { HistoryButton } from "@/components/goalplan/HistoryPanel";
import PinnedComment from "@/components/goalplan/PinnedComment";
import YearSelect from "@/components/goalplan/YearSelect";
import { hasDuplicateNames, sumWeight } from "@/components/goalplan/weightage";
import { useGoalYear, useKeepGoalYear } from "@/hooks/goalYear";
import { BTN_OUTLINE, BTN_PRIMARY } from "@/components/goalplan/fields";
import { saveMyPlan, sendPlanForApproval, useMyGoalPlan, type MyPlanResponse, type PlanGoal } from "@/hooks/goalplan";

export default function MyGoalPlan() {
  const year = useGoalYear();
  const { data, isLoading, isError, refetch } = useMyGoalPlan(year);
  useKeepGoalYear(data?.year);
  const [goals, setGoals] = useState<PlanGoal[]>([]);
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);
  const [sendOpen, setSendOpen] = useState(false);
  const [panel, setPanel] = useState<"history" | "review" | null>(null);
  // Step 1 shows the perspective weightage; "Goals →" moves to the goals table.
  const [view, setView] = useState<"perspectives" | "goals">("perspectives");
  // Goals view tab: the yearly plan, or one approved quarter's achievement.
  const [tab, setTab] = useState("Plan");
  // The perspective whose goals are open in the pop-up.
  const [dialog, setDialog] = useState<string | null>(null);

  // Only a changed plan resets the form, so adding a perspective keeps unsaved goals.
  useEffect(() => {
    if (!data) return;
    setGoals(data.plan?.goals ?? []);
    setComment(data.plan?.employee_comment ?? "");
    setTab("Plan");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data?.plan, data?.year]);

  if (isLoading) return null;
  if (isError || !data) {
    return <Notice tone="rejected" title="Your yearly goals could not be loaded" message="Please refresh the page. If it keeps failing, contact HR." />;
  }

  const plan = data.plan;
  const editable = plan ? plan.editable : data.planning_open;

  const perspectives = planPerspectives(data, goals, editable);
  const blockers = sendBlockers(goals);
  const approvedQuarters = data.quarters.filter((q) => q.status === "Approved");
  const shownQuarter = approvedQuarters.find((q) => q.quarter === tab);
  const dialogPerspective = perspectives.find((p) => p.perspective === dialog);

  const save = async (employeeComment = comment) => {
    // A blank row would fail on the server; say which one here instead.
    const blank = goals.findIndex((g) => !(g.goal || "").trim());
    if (blank >= 0) {
      toast.error(`Goal ${blank + 1} under ${goals[blank].perspective} has no name. Enter a name or delete the row.`);
      throw new Error("blank goal");
    }
    const name = await saveMyPlan({ year: data.year, goals, employee_comment: employeeComment });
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
              <YearSelect year={data.year} years={data.years} />
              <StatusBadge status={plan?.status ?? "Not Started"} />
            </div>
            <p className="mt-0.5 text-xs text-gray-500">
              {plan?.manager_name ? `Reporting manager: ${plan.manager_name}` : "Set your goals, then send them for approval."}
            </p>
          </div>
          <div className="flex items-center gap-2">
            {/* Save and send only on the Goals step, not on the perspectives. */}
            {editable && view === "goals" && (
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
            {plan && (
              <>
                <button type="button" className={`${BTN_OUTLINE} h-8 px-3`} onClick={() => setPanel("review")}>
                  <MessageSquareText className="size-4" /> Audit
                </button>
                <HistoryButton onClick={() => setPanel("history")} />
              </>
            )}
          </div>
        </div>

        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4">
          {!plan && !data.planning_open && (
            <Notice tone="info" title="Goal planning is not open" message="You can create your yearly goals once HR opens planning." />
          )}
          {/* Always one line while editing, so the table does not move as the checklist changes. */}
          {editable && view === "goals" && (
            <div className="shrink-0 truncate rounded-md border border-gray-200 bg-gray-50 px-3 py-2 text-xs text-gray-600"
              title={blockers.length ? blockers.join("\n") : undefined}>
              {blockers.length > 0
                ? <><span className="font-medium text-gray-700">To send for approval: </span>{blockers.join(" · ")}</>
                : <span className="font-medium text-st-approved">Ready to send for approval.</span>}
            </div>
          )}
          {plan?.planning_closed && (
            <Notice tone="info" title={`Yearly planning for ${data.year} is closed`}
              message="This draft can no longer be changed or sent. Ask HR to reopen yearly planning if it still needs to be sent." />
          )}
          {plan?.status === "Rejected" && (
            <Notice tone="rejected" title="Rejected by your manager"
              message={plan.manager_comment || "Please revise and send again."} />
          )}
          {plan?.weightage_revised_on && (
            <Notice tone="info" title={`Weightage changed by an admin on ${plan.weightage_revised_on.slice(0, 10)}`}
              message={`${plan.weightage_revision_note ?? ""} Approved quarters keep their weightage; the next quarter starts from the new one.`} />
          )}
          {plan?.status === "Pending Approval" && (
            <Notice tone="pending" title="Waiting for approval" message="Your manager is reviewing this plan. It can't be changed now." />
          )}


          {view === "perspectives" ? (
            // Step 1: perspective weightage (and the Q1-Q4 breakdown once approved).
            <section className="flex shrink-0 flex-col gap-4">
              <div className="flex flex-wrap items-start gap-4">
                <div className="flex min-w-0 flex-[1_1_360px] max-w-xl flex-col gap-1.5">
                  <div className="flex items-center gap-1">
                    <h2 className="font-semibold text-gray-800">Perspective weightage</h2>
                    {data.can_add_perspective && <div className="ml-auto"><AddPerspective onAdded={refetch} /></div>}
                  </div>
                  <PerspectiveTable perspectives={perspectives} />
                </div>
                {plan?.status === "Approved" && (
                  <div className="flex min-w-0 flex-[1_1_360px] flex-col gap-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <h2 className="font-semibold text-gray-800">Quarterly breakdown</h2>
                      <span className="text-xs text-gray-600">
                        YTD score: <span className="font-semibold text-gray-800">{plan.yearly_score ?? 0}</span> / 100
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
                  {editable && " · the perspective weightage is the total of its goals"}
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
                  </div>
                )}
              </div>
              {!shownQuarter && plan?.status === "Approved" && (
                <PinnedComment status={plan.status} comment={plan.manager_comment} by={plan.status === "Approved" ? plan.approved_by_name : plan.manager_name} />
              )}
              {shownQuarter ? (
                <QuarterResultTable quarter={shownQuarter} perspectives={perspectives} />
              ) : (
                <GoalTable goals={goals} perspectives={perspectives} editable={editable} onChange={setGoals} showYtd={plan?.status === "Approved"}
                  onOpenPerspective={setDialog} />
              )}
            </section>
          )}
        </div>
      </div>

      <GoalsDialog open={!!dialogPerspective} onClose={() => setDialog(null)}
        title={`${dialog} · goals`}
        subtitle={<>Perspective {Number(dialogPerspective?.weightage || 0)}% · plan total {sumWeight(goals)}% of 100%</>}
        actions={editable && (
          <button type="button" className={BTN_OUTLINE} disabled={busy} onClick={() => run(() => save(), "Saved")}>
            <Save className="size-4" /> Save draft
          </button>
        )}>
        {dialogPerspective && (
          <GoalTable goals={goals} perspectives={[dialogPerspective]} editable={editable} onChange={setGoals} showYtd={plan?.status === "Approved"} />
        )}
      </GoalsDialog>

      <HistoryPanel open={panel !== null} onClose={() => setPanel(null)} commentsOnly={panel === "review"} doctype="JH Goal Plan"
        name={plan?.name} title={`Yearly Goals ${data.year}`} />

      <SendDialog
        open={sendOpen}
        initialComment="" // a new comment for each send, also when resending after a rejection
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

// Every perspective is listed. While editing, its weightage is the total of its goals.
function planPerspectives(data: MyPlanResponse, goals: PlanGoal[], editable: boolean) {
  const saved = data.plan?.perspectives ?? [];
  const used = [...saved, ...goals].map((row) => row.perspective);
  return [...new Set([...data.perspective_options, ...used])].map((perspective) => ({
    perspective,
    weightage: editable
      ? sumWeight(goals.filter((g) => g.perspective === perspective))
      : saved.find((p) => p.perspective === perspective)?.weightage ?? 0,
  }));
}

// Why the plan can't be sent yet; empty when it can.
function sendBlockers(goals: PlanGoal[]) {
  const reasons: string[] = [];
  const total = sumWeight(goals);
  if (total !== 100) reasons.push(`goal weightage is ${total}%, needs 100%`);
  if (!goals.length) reasons.push("add at least one goal");
  if (goals.some((g) => g.uom === "Percentage" && Math.abs(yearFromQuarters(g) - Number(g.yearly_target || 0)) > 0.01))
    reasons.push("a Percentage goal's yearly target must be the average of its quarters: enter the yearly target again");
  if (goals.some((g) => g.uom && g.uom !== "Percentage" && g.uom !== "Text" && Math.abs(yearFromQuarters(g) - Number(g.yearly_target || 0)) > 0.01))
    reasons.push("a goal's quarter targets must add up to its yearly target");
  if (goals.some((g) => !g.uom)) reasons.push("every goal needs a UOM");
  if (goals.some((g) => !g.goal.trim())) reasons.push("every goal needs a name");
  if (goals.some((g) => g.goal.trim() && !(Number(g.weightage) > 0))) reasons.push("every goal needs a weightage above 0%");
  if (hasDuplicateNames(goals)) reasons.push("two goals have the same name");
  return reasons;
}
