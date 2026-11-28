import { useEffect, useState } from "react";
import { useParams } from "react-router";
import { toast } from "sonner";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ArrowRight, Save, Send } from "lucide-react";
import Alert from "@/components/ui/alert/Alert";
import StatusBadge from "@/components/goalplan/StatusBadge";
import PerspectiveTable from "@/components/goalplan/PerspectiveTable";
import QuarterGoalTable, { achievement } from "@/components/goalplan/QuarterGoalTable";
import { BTN_OUTLINE, BTN_PRIMARY } from "@/components/goalplan/fields";
import SendDialog from "@/components/goalplan/SendDialog";
import HistoryPanel, { HistoryButton } from "@/components/goalplan/HistoryPanel";
import EditButton from "@/components/goalplan/EditButton";
import { saveMyQuarter, sendQuarterForApproval, useMyQuarter, type PlanPerspective, type QuarterItem } from "@/hooks/goalplan";

// Same layout as the yearly plan: perspectives first, then the goals table.
export default function MyQuarterGoals() {
  const quarter = (useParams().quarter || "q1").toUpperCase();
  const queryClient = useQueryClient();
  const { data, isLoading, refetch: refetchQuarter } = useMyQuarter(quarter);
  // The sidebar shows each quarter's status from the yearly plan, so refresh that too.
  const refetch = () => Promise.all([refetchQuarter(), queryClient.invalidateQueries({ queryKey: ["my-goal-plan"] })]);
  const [items, setItems] = useState<QuarterItem[]>([]);
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);
  const [sendOpen, setSendOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [view, setView] = useState<"perspectives" | "goals">("perspectives");
  // A rejected quarter opens read-only; the edit icon unlocks it for changes and sending again.
  const [editing, setEditing] = useState(false);

  useEffect(() => {
    setItems(data?.items ?? []);
    setComment(data?.employee_comment ?? "");
    setEditing(false);
  }, [data]);

  // Each quarter starts on its perspectives.
  useEffect(() => setView("perspectives"), [quarter]);

  if (isLoading) return null;
  if (!data) {
    return <Alert variant="error" title={`${quarter} could not be loaded`} message="Please refresh the page. If it keeps failing, contact HR." />;
  }

  const perspectives = data.perspectives ?? [];
  const status = data.status ?? "Not Started";
  const rejected = status === "Rejected";
  const editable = Boolean(data.editable) && (!rejected || editing);
  const editButton = rejected && data.editable && !editing
    ? <EditButton label="Edit and send again" onClick={() => setEditing(true)} />
    : null;
  const blockers = sendBlockers(perspectives, items);
  // Live score while editing; the saved score once approved.
  const score = items.reduce((sum, item) => sum + (achievement(item) * Number(item.weightage || 0)) / 100, 0);

  const save = async (employeeComment = comment) => {
    const name = await saveMyQuarter({ quarter, items, employee_comment: employeeComment });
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
            {data.name && <HistoryButton onClick={() => setHistoryOpen(true)} />}
          </div>
        </div>

        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4">
          {!data.perspectives && (
            <Alert variant="info" title="No yearly plan yet" message="Your quarterly goals come from your yearly goal plan." />
          )}
          {data.perspectives && !data.plan_approved && (
            <Alert variant="info" title="Yearly plan not approved yet" message="These are your planned goals. You can fill this quarter once your yearly plan is approved." />
          )}
          {data.plan_approved && status === "Not Started" && !data.is_open && (
            <Alert variant="info" title={`${quarter} is not open`} message="You can fill this quarter once HR opens it." />
          )}
          {rejected && (
            <Alert variant="error" title="Rejected by your manager"
              message={`${data.manager_comment || "Please revise and send again."}${editing ? "" : " Use the edit icon to make changes."}`} />
          )}
          {status === "Pending Approval" && (
            <Alert variant="warning" title="Waiting for approval" message="Your manager is reviewing this quarter. It can't be changed now." />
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
                <PerspectiveTable perspectives={perspectives} goals={items} editable={false} onChange={() => undefined} />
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
                  {editButton}
                </div>
              </div>
              <QuarterGoalTable quarter={quarter} items={items} perspectives={perspectives} editable={editable} onChange={setItems} />
            </section>
          ))}
        </div>
      </div>

      <HistoryPanel open={historyOpen} onClose={() => setHistoryOpen(false)} doctype="JH Goal Quarterly Review"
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
    const total = items.filter((i) => i.perspective === p.perspective).reduce((sum, i) => sum + Number(i.weightage || 0), 0);
    if (total !== Number(p.weightage)) reasons.push(`${p.perspective} goals are ${total}% of ${p.weightage}%`);
  }
  if (items.some((i) => !i.goal.trim())) reasons.push("every goal needs a name");
  return reasons;
}
