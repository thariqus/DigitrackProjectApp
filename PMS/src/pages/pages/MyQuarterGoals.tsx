import { useEffect, useState } from "react";
import { useParams } from "react-router";
import { toast } from "sonner";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ArrowRight, MessageSquareText, Save, Send } from "lucide-react";
import Notice from "@/components/goalplan/Notice";
import StatusBadge from "@/components/goalplan/StatusBadge";
import PerspectiveTable from "@/components/goalplan/PerspectiveTable";
import QuarterGoalTable, { achievement, quarterYtd } from "@/components/goalplan/QuarterGoalTable";
import { weighted } from "@/components/goalplan/ytd";
import { RatingBadge, ratingForScore } from "@/components/goalplan/rating";
import { sumWeight } from "@/components/goalplan/weightage";
import { useGoalYear, useKeepGoalYear } from "@/hooks/goalYear";
import { BTN_OUTLINE, BTN_PRIMARY } from "@/components/goalplan/fields";
import SendDialog from "@/components/goalplan/SendDialog";
import HistoryPanel, { HistoryButton } from "@/components/goalplan/HistoryPanel";
import { saveMyQuarter, sendQuarterForApproval, useMyQuarter, type PlanPerspective, type QuarterItem } from "@/hooks/goalplan";

// Same layout as the yearly plan: perspectives first, then the goals table.
export default function MyQuarterGoals() {
  const quarter = (useParams().quarter || "q1").toUpperCase();
  const queryClient = useQueryClient();
  // The year picked on Yearly Goals.
  const year = useGoalYear();
  const { data, isLoading, refetch: refetchQuarter } = useMyQuarter(quarter, year);
  useKeepGoalYear(data?.year);
  // The sidebar shows each quarter's status from the yearly plan, so refresh that too.
  const refetch = () => Promise.all([refetchQuarter(), queryClient.invalidateQueries({ queryKey: ["my-goal-plan"] })]);
  const [items, setItems] = useState<QuarterItem[]>([]);
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);
  const [sendOpen, setSendOpen] = useState(false);
  const [panel, setPanel] = useState<"history" | "review" | null>(null);
  const [view, setView] = useState<"perspectives" | "goals">("perspectives");

  useEffect(() => {
    setItems(data?.items ?? []);
    setComment(data?.employee_comment ?? "");
  }, [data]);

  // Each quarter starts on its perspectives.
  useEffect(() => setView("perspectives"), [quarter, data?.year]);

  if (isLoading) return null;
  if (!data) {
    return <Notice tone="rejected" title={`${quarter} could not be loaded`} message="Please refresh the page. If it keeps failing, contact HR." />;
  }

  const perspectives = data.perspectives ?? [];
  const status = data.status ?? "Not Started";
  const rejected = status === "Rejected";
  const editable = Boolean(data.editable);
  const blockers = sendBlockers(perspectives, items);
  // Live score while editing; the saved score once approved.
  const score = items.reduce((sum, item) => sum + weighted(achievement(item), item.weightage), 0);
  const approved = status === "Approved";
  const ytdScore = approved && data.ytd_score != null
    ? data.ytd_score
    : items.reduce((sum, item) => sum + weighted(quarterYtd(item, approved).pct, item.weightage), 0);

  const save = async (employeeComment = comment) => {
    const name = await saveMyQuarter({ year: data.year, quarter, items, employee_comment: employeeComment });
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
              <h1 className="text-lg font-semibold text-gray-800">Quarterly Goals</h1>
              <span className="text-lg font-semibold text-gray-800">{quarter} {data.year}</span>
              <StatusBadge status={status} />
            </div>
            <p className="mt-0.5 text-xs text-gray-500">
              {data.manager_name && <>Reporting manager: {data.manager_name} · </>}
              Quarter score: <span className="font-semibold text-gray-800">{(editable ? score : data.quarter_score ?? score).toFixed(2)}</span> / 100
              {" · "}YTD score: <span className="font-semibold text-gray-800">{ytdScore.toFixed(2)}</span>
              {status !== "Not Started" && <>{" · "}<RatingBadge prefix="Provisional:" rating={ratingForScore(ytdScore)} /></>}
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
            {data.name && (
              <>
                <button type="button" className={`${BTN_OUTLINE} h-8 px-3`} onClick={() => setPanel("review")}>
                  <MessageSquareText className="size-4" /> Last review
                </button>
                <HistoryButton onClick={() => setPanel("history")} />
              </>
            )}
          </div>
        </div>

        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4">
          {!data.perspectives && (
            <Notice tone="info" title="No yearly plan yet" message="Your quarterly goals come from your yearly goal plan." />
          )}
          {data.perspectives && !data.plan_approved && (
            <Notice tone="info" title="Yearly plan not approved yet" message="These are your planned goals. You can fill this quarter once your yearly plan is approved." />
          )}
          {data.plan_approved && status === "Not Started" && !data.previous_approved && (
            <Notice tone="info" title="Previous quarter not approved yet" message={`You can fill ${quarter} once the quarter before it is approved.`} />
          )}
          {data.plan_approved && status === "Not Started" && data.previous_approved && !data.is_open && (
            <Notice tone="info" title={`${quarter} is not open`} message="You can fill this quarter once HR opens it." />
          )}
          {rejected && (
            <Notice tone="rejected" title="Rejected by your manager"
              message={data.manager_comment || "Please revise and send again."} />
          )}
          {status === "Pending Approval" && (
            <Notice tone="pending" title="Waiting for approval" message="Your manager is reviewing this quarter. It can't be changed now." />
          )}
          {editable && blockers.length > 0 && (
            <div className="rounded-md border border-gray-200 bg-gray-50 px-3 py-2 text-xs text-gray-600">
              <span className="font-medium text-gray-700">To send for approval: </span>{blockers.join(" · ")}
            </div>
          )}

          {data.perspectives && (view === "perspectives" ? (
            // Step 1: perspective weightage, fixed by the yearly plan.
            <section className="flex shrink-0 flex-col gap-4">
              <div className="flex min-w-0 max-w-xl flex-col gap-1.5">
                <div className="flex items-center gap-1">
                  <h2 className="font-semibold text-gray-800">Perspective weightage</h2>
                  <span className="text-xs text-gray-500">(fixed by the yearly plan)</span>
                </div>
                <PerspectiveTable perspectives={perspectives} quarterGoals={items} />
              </div>
              <div className="flex items-center gap-3">
                <button type="button" className={BTN_PRIMARY} onClick={() => setView("goals")}>
                  Goals <ArrowRight className="size-4" />
                </button>
                <span className="text-xs text-gray-500">{items.length} {items.length === 1 ? "goal" : "goals"}</span>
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
                <div className="flex items-center gap-1">
                  <h2 className="font-semibold text-gray-800">Goals</h2>
                </div>
              </div>
              <QuarterGoalTable quarter={quarter} items={items} perspectives={perspectives} editable={editable} approved={approved} onChange={setItems} reviewName={data.name} />
            </section>
          ))}
        </div>
      </div>

      <HistoryPanel open={panel !== null} onClose={() => setPanel(null)} commentsOnly={panel === "review"} doctype="JH Goal Quarterly Review"
        name={data.name} title={`${quarter} ${data.year}`} />

      <SendDialog
        open={sendOpen}
        initialComment={comment}
        busy={busy}
        onClose={() => setSendOpen(false)}
        onSend={(text) => {
          setComment(text);
          run(async () => {
            const sent = await sendQuarterForApproval(await save(text));
            setSendOpen(false);
            await refetch();
            return sent;
          }, "Sent for approval");
        }}
      />
    </div>
  );
}

// Perspective weightage is fixed by the yearly plan; the quarter's goals must still add up to it.
function sendBlockers(perspectives: PlanPerspective[], items: QuarterItem[]) {
  const reasons: string[] = [];
  for (const p of perspectives) {
    const total = sumWeight(items.filter((i) => i.perspective === p.perspective));
    if (total !== Number(p.weightage)) reasons.push(`${p.perspective} goals are ${total}% of ${p.weightage}%`);
  }
  if (items.some((i) => !i.plan_item && !i.uom)) reasons.push("every new goal needs a UOM");
  if (items.some((i) => !i.goal.trim())) reasons.push("every goal needs a name");
  return reasons;
}
