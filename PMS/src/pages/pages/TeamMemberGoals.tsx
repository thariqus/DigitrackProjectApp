import { useEffect, useRef, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router";
import { toast } from "sonner";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, CalendarCheck, MessageSquareText } from "lucide-react";
import Notice from "@/components/goalplan/Notice";
import StatusBadge from "@/components/goalplan/StatusBadge";
import StatusDot from "@/components/goalplan/StatusDot";
import PerspectiveTable from "@/components/goalplan/PerspectiveTable";
import GoalTable from "@/components/goalplan/GoalTable";
import QuarterGoalTable, { isRated, quarterYtd, type TextRatings } from "@/components/goalplan/QuarterGoalTable";
import { weighted } from "@/components/goalplan/ytd";
import { RatingBadge, ratingForScore } from "@/components/goalplan/rating";
import PinnedComment from "@/components/goalplan/PinnedComment";
import HistoryPanel from "@/components/goalplan/HistoryPanel";
import DecisionDialog, { type Decision } from "@/components/goalplan/DecisionDialog";
import YearlyReviewDialog from "@/components/goalplan/YearlyReviewDialog";
import { useGoalYear } from "@/hooks/goalYear";
import { BTN_OUTLINE, BTN_PRIMARY } from "@/components/goalplan/fields";
import { approveGoal, markSeen, rejectGoal, useMemberPlan, useMemberQuarter, type GoalStatus } from "@/hooks/goalplan";

const QUARTERS = ["Q1", "Q2", "Q3", "Q4"];
const PENDING: GoalStatus = "Pending Approval";

// Manager's read-only preview of one employee: perspectives, yearly goals and each quarter,
// with Approve / Reject for whatever is waiting for review.
export default function TeamMemberGoals() {
  const employee = useParams().employee ?? "";
  const [params] = useSearchParams();
  const goalYear = useGoalYear();
  const year = params.get("year") ?? goalYear;
  const queryClient = useQueryClient();
  const { data, isLoading, isError } = useMemberPlan(employee, year);
  const [tab, setTab] = useState("Perspectives");
  const quarterTab = QUARTERS.includes(tab) ? tab : null;
  const { data: quarter } = useMemberQuarter(employee, quarterTab, data?.year);
  const [decision, setDecision] = useState<Decision | null>(null);
  const [busy, setBusy] = useState(false);
  const [ratings, setRatings] = useState<TextRatings>({});
  const [reviewOpen, setReviewOpen] = useState(false);
  // The employee's yearly submission, in a pop-up: opens by itself once Q4 is approved.
  const [yearlyOpen, setYearlyOpen] = useState(false);

  // Open on what is waiting for review: the yearly plan, else the quarter sent for approval.
  const openedOn = useRef<string | null>(null);
  useEffect(() => {
    if (!data || openedOn.current === `${employee}-${data.year}`) return;
    openedOn.current = `${employee}-${data.year}`;
    const waiting = data.plan?.status === PENDING
      ? "Yearly Goals"
      : data.quarters.find((q) => q.status === PENDING)?.quarter;
    if (waiting) setTab(waiting);
  }, [data, employee]);

  // Opening the preview marks what the employee sent so far as seen.
  useEffect(() => {
    if (!employee) return;
    markSeen(employee).then(() => queryClient.invalidateQueries({ queryKey: ["team-goals"] })).catch(() => undefined);
  }, [employee, queryClient]);

  if (isLoading) return null;
  // The server refused or failed (for example, not this employee's manager): don't call it "no plan".
  if (isError) {
    return <Notice tone="rejected" title="This plan could not be loaded" message="You may not have access to this employee's goals." />;
  }
  if (!data?.plan) {
    return <Notice tone="info" title="No yearly plan" message="This employee has not started a yearly plan for this year." />;
  }

  const plan = data.plan;
  const quarterStatus = Object.fromEntries(data.quarters.map((q) => [q.quarter, q.status])) as Record<string, GoalStatus>;
  // Quarters open one at a time: Q1 once the plan is approved, each next one once the one before is approved.
  const quarterTabs: string[] = [];
  if (plan.status === "Approved") {
    for (const q of QUARTERS) {
      quarterTabs.push(q);
      if (quarterStatus[q] !== "Approved") break;
    }
  }
  const tabs = [
    { name: "Perspectives", status: plan.status },
    { name: "Yearly Goals", status: plan.status },
    ...quarterTabs.map((q) => ({ name: q, status: quarterStatus[q] })),
  ];

  // The record the open tab is about: the yearly plan (perspectives and goals are one decision) or a quarter.
  const record = quarterTab
    ? { doctype: "JH Goal Quarterly Review" as const, name: quarter?.name ?? null, status: (quarter?.status ?? "Not Started") as GoalStatus, label: `${quarterTab} ${data.year}` }
    : { doctype: "JH Goal Plan" as const, name: plan.name, status: plan.status, label: `Yearly Goals ${data.year}` };
  const canDecide = record.status === PENDING && Boolean(record.name);

  const textGoals = quarterTab && canDecide ? (quarter?.items ?? []).filter((i) => i.uom === "Text" && i.name) : [];
  const unrated = textGoals.filter((i) => !isRated(ratings[i.name!])).length;
  // Includes the ratings being typed, so the manager sees the effect before approving.
  const ytdScore = (quarter?.items ?? []).reduce(
    (sum, item) => sum + weighted(quarterYtd(item, quarter?.status === "Approved", ratings[item.name ?? ""]).pct, item.weightage), 0);

  const decide = async (choice: Decision, comment: string) => {
    if (!record.name) return;
    setBusy(true);
    try {
      if (choice === "approve") await approveGoal(record.doctype, record.name, comment, Object.fromEntries(textGoals.map((i) => [i.name!, ratings[i.name!]])));
      else await rejectGoal(record.doctype, record.name, comment);
      toast.success(choice === "approve" ? "Approved" : "Rejected");
      setDecision(null);
      await Promise.all(
        ["member-plan", "member-quarter", "team-goals", "goal-history", "yearly-submission"].map((key) => queryClient.invalidateQueries({ queryKey: [key] }))
      );
      // Approving Q4 completes the year and creates the yearly evaluation: wait until the yearly
      // list has it, then open the yearly review (opening earlier showed "Not ready yet").
      if (choice === "approve" && quarterTab === "Q4") {
        await queryClient.refetchQueries({ queryKey: ["yearly-submission"] });
        setYearlyOpen(true);
      }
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
            <Link to="/team-goals" className="inline-flex items-center gap-1 text-xs font-medium text-[#972e26] hover:underline">
              <ArrowLeft className="size-3.5" /> Goal Approvals
            </Link>
            <div className="mt-0.5 flex items-center gap-3">
              <h1 className="text-lg font-semibold text-gray-800">{data.employee_name}</h1>
              <span className="text-lg font-semibold text-gray-800">{record.label}</span>
              <StatusBadge status={record.status} />
            </div>
          </div>
          <div className="flex items-center gap-2">
            {canDecide && (
              <>
                <button type="button" className={BTN_OUTLINE} disabled={busy} onClick={() => setDecision("reject")}>
                  Reject
                </button>
                <button type="button" className={BTN_PRIMARY} disabled={busy || unrated > 0}
                  title={unrated ? "Rate every Text goal first" : undefined} onClick={() => setDecision("approve")}>
                  Approve
                </button>
              </>
            )}
            {quarterStatus.Q4 === "Approved" && (
              <button type="button" className={`${BTN_OUTLINE} h-8 px-3`} onClick={() => setYearlyOpen(true)}>
                <CalendarCheck className="size-4" /> Yearly Submission
              </button>
            )}
            <button type="button" className={`${BTN_OUTLINE} h-8 px-3`} disabled={!record.name} onClick={() => setReviewOpen(true)}>
              <MessageSquareText className="size-4" /> Audit
            </button>
          </div>
        </div>

        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4">
          {/* A tab waiting for review is amber so it stands out. */}
          <div role="tablist" className="flex shrink-0 flex-wrap gap-1 self-start rounded-lg bg-gray-100 p-1 text-sm">
            {tabs.map((t) => {
              const pending = t.status === PENDING;
              const active = tab === t.name;
              return (
                <button key={t.name} type="button" role="tab" aria-selected={active} onClick={() => setTab(t.name)}
                  className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1 font-medium ${
                    active
                      ? pending ? "bg-st-pending text-white shadow-theme-xs" : "bg-white text-[#972e26] shadow-theme-xs"
                      : pending ? "bg-st-pending-soft text-st-pending hover:bg-st-pending-line" : "text-gray-600 hover:text-gray-800"
                  }`}>
                  {!pending && QUARTERS.includes(t.name) && <StatusDot status={t.status} />}
                  {t.name}
                  {pending && <span className="text-[11px] font-semibold">· review</span>}
                </button>
              );
            })}
          </div>

          {tab === "Perspectives" && (
            <section className="flex min-w-0 max-w-xl shrink-0 flex-col gap-1.5">
              <h2 className="font-semibold text-gray-800">Perspective weightage</h2>
              <PerspectiveTable perspectives={plan.perspectives} />
              {canDecide && <p className="text-xs text-gray-500">Perspectives and yearly goals are approved or rejected together.</p>}
            </section>
          )}

          {tab === "Yearly Goals" && (
            <section className="flex min-h-0 flex-1 flex-col gap-3">
              <PinnedComment status={plan.status} comment={plan.manager_comment} by={plan.status === "Approved" ? plan.approved_by_name : plan.manager_name} />
              <GoalTable goals={plan.goals} perspectives={plan.perspectives} editable={false} onChange={() => undefined} showYtd={plan.status === "Approved"} />
            </section>
          )}

          {quarterTab && quarter && (
            <section className="flex min-h-0 flex-1 flex-col gap-3">
              {quarter.status === "Not Started" && (
                <Notice tone="info" title={`${quarterTab} not started`} message="The employee has not saved this quarter yet. These are the planned goals." />
              )}
              {unrated > 0 && (
                <Notice tone="pending" title="Rate the Text goals" message={`${unrated} left. Enter 0 to 100% in the Actual column, then approve.`} />
              )}
              <p className="shrink-0 text-xs text-gray-500">
                Quarter score: <span className="font-semibold text-gray-800">{(quarter.quarter_score ?? 0).toFixed(2)}</span> / 100
                {" · "}YTD score: <span className="font-semibold text-gray-800">{ytdScore.toFixed(2)}</span>
                {quarter.status !== "Not Started" && <>{" · "}<RatingBadge prefix="Provisional:" rating={ratingForScore(ytdScore)} /></>}
              </p>
              <QuarterGoalTable quarter={quarterTab} items={quarter.items ?? []} perspectives={quarter.perspectives ?? []}
                editable={false} approved={quarter.status === "Approved"} onChange={() => undefined} ratings={ratings}
                onRate={canDecide ? (name, rating) => setRatings((all) => ({ ...all, [name]: rating })) : undefined} />
            </section>
          )}
        </div>
      </div>

      <DecisionDialog decision={decision} subject={quarterTab ? `${data.employee_name}'s ${quarterTab}` : `${data.employee_name}'s yearly plan`}
        busy={busy} onClose={() => setDecision(null)} onConfirm={decide} />
      <YearlyReviewDialog open={yearlyOpen} onClose={() => setYearlyOpen(false)} goalPlan={plan.name}
        year={String(data.year)} employeeName={data.employee_name} />
      <HistoryPanel open={reviewOpen} onClose={() => setReviewOpen(false)} doctype={record.doctype} name={record.name}
        title={record.label} commentsOnly />
    </div>
  );
}
