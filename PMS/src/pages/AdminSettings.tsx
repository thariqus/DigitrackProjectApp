import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Check, Lock, Trash2 } from "lucide-react";
import { StarRow } from "@/components/goalplan/rating";
import frappeClient from "@/utils/frappe-client";
import { Modal } from "@/components/ui/modal";
import Notice from "@/components/goalplan/Notice";
import { BTN_ICON, BTN_OUTLINE, BTN_PRIMARY, SelectBox } from "@/components/goalplan/fields";

type Row = { year: string; quaterly: string; from: string; to: string; current: boolean; closed: boolean; remark: string };

type Settings = {
  min_no_of_goals: number | null;
  min_value: number | null;
  max_value: number | null;
  enable_goal_submission: boolean;
  enable_goal_evaluation: boolean;
  enable_yearly_appraisal: boolean;
  email_template: string;
  goal_open_year: string;
  goal_open_quarter: string;
  goal_plan_window_open: boolean;
  q4_not_approved: number;
  bell_curve: BellRow[];
  rows: Row[];
};

type BellRow = { rating: number; expected_percentage: number | null };
const RATINGS = [1, 2, 3, 4, 5];

// What a save changes in the goal cycle; everything else is sent as loaded.
type CyclePatch = Partial<Pick<Settings, "goal_open_year" | "goal_open_quarter" | "goal_plan_window_open" | "enable_yearly_appraisal" | "rows" | "bell_curve">>;

// A step HR confirms before it is saved.
type Confirm = { title: string; message: string; label: string; patch: CyclePatch; done: string };

const QUARTERS = ["Q1", "Q2", "Q3", "Q4"];
const STEPS = ["Annual goal setting", ...QUARTERS, "Year-end appraisal", "Cycle closed"];
const APPRAISAL_STEP = STEPS.indexOf("Year-end appraisal");
const CLOSED_STEP = STEPS.length - 1;
const FIRST_YEARS = Array.from({ length: 5 }, (_, i) => String(new Date().getFullYear() - 1 + i));

// Where the open year stands, as its index in STEPS (-1: no year opened yet).
function currentStep(s: Settings): number {
  if (!s.goal_open_year) return -1;
  if (s.rows.some((r) => r.year === s.goal_open_year && r.closed)) return CLOSED_STEP;
  if (s.enable_yearly_appraisal) return APPRAISAL_STEP;
  return s.goal_open_quarter ? STEPS.indexOf(s.goal_open_quarter) : 0;
}

function openYear(year: string): Confirm {
  return {
    title: `Open ${year}`, label: `Open ${year}`, done: `${year} is open for yearly planning.`,
    message: `Employees can create and send their ${year} yearly plans. No quarter is open yet: open Q1 when HR is ready.`,
    patch: { goal_open_year: year, goal_open_quarter: "", goal_plan_window_open: true, enable_yearly_appraisal: false },
  };
}

// The one step that moves the cycle forward from where it is; null while waiting for the cycle to close.
function nextAction(s: Settings, step: number): Confirm | null {
  const year = s.goal_open_year;
  if (step === CLOSED_STEP) return openYear(String(Number(year) + 1));
  if (step >= 0 && step <= 3) {
    const open = QUARTERS[step]; // Annual goal setting -> Q1, Q1 -> Q2, ...
    const before = step > 0 ? ` and ${QUARTERS[step - 1]} is approved` : "";
    return {
      title: `Open ${open} ${year}`, label: `Open ${open}`, done: `${open} ${year} is open.`,
      message: `${open} becomes the current period. Each employee can start ${open} once their yearly plan is approved${before}. This cannot be undone.`,
      patch: { goal_open_quarter: open },
    };
  }
  if (step === 4) {
    const waiting = s.q4_not_approved
      ? ` ${s.q4_not_approved} employee${s.q4_not_approved === 1 ? " still has" : "s still have"} Q4 not approved: their yearly review opens only after Q4 is approved.`
      : " All Q4 reviews are approved.";
    return {
      title: "Start the year-end appraisal", label: "Start year-end appraisal", done: `The ${year} year-end appraisal has started.`,
      message: `Managers can do the Yearly Submission for their team, and yearly planning closes.${waiting}`,
      patch: { enable_yearly_appraisal: true, goal_plan_window_open: false },
    };
  }
  return null;
}

export default function AdminSettings() {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [dates, setDates] = useState<Record<string, { from: string; to: string }>>({});
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const [busy, setBusy] = useState(false);

  const load = async () => {
    try {
      const res = await frappeClient.api.get("jh_digitrack.api.pms_admin_settings.get_pms_settings");
      const d = res.message;
      setSettings({
        ...d,
        enable_goal_submission: !!d.enable_goal_submission,
        enable_goal_evaluation: !!d.enable_goal_evaluation,
        enable_yearly_appraisal: !!d.enable_yearly_appraisal,
        goal_plan_window_open: !!d.goal_plan_window_open,
        goal_open_year: d.goal_open_year ?? "",
        goal_open_quarter: d.goal_open_quarter ?? "",
        q4_not_approved: d.q4_not_approved ?? 0,
        bell_curve: d.bell_curve ?? [],
        email_template: d.email_template ?? "",
        rows: (d.rows ?? []).map((r: any) => ({
          year: r.year ?? "", quaterly: r.quaterly ?? "", from: r.from ?? "", to: r.to ?? "",
          current: !!r.current, closed: !!r.closed, remark: r.remark ?? "",
        })),
      });
      setDates({});
    } catch {
      // The API client shows the server's message.
    }
  };
  useEffect(() => { load(); }, []);

  // Each step saves at once; the server checks the order of the cycle.
  const save = async (patch: CyclePatch, done: string) => {
    if (!settings) return;
    const next = { ...settings, ...patch };
    setBusy(true);
    try {
      await frappeClient.api.post("jh_digitrack.api.pms_admin_settings.save_pms_settings", {
        min_no_of_goals: next.min_no_of_goals,
        min_value: next.min_value,
        max_value: next.max_value,
        enable_goal_submission: next.enable_goal_submission ? 1 : 0,
        enable_goal_evaluation: next.enable_goal_evaluation ? 1 : 0,
        enable_yearly_appraisal: next.enable_yearly_appraisal ? 1 : 0,
        email_template: next.email_template,
        rows: next.rows.map(({ year, quaterly, from, to, current }) => ({ year, quaterly, from, to, current })),
        goal_open_year: next.goal_open_year,
        goal_plan_window_open: next.goal_plan_window_open ? 1 : 0,
        goal_open_quarter: next.goal_open_quarter,
        // Sent only when the Bell Curve is saved, so other saves keep it as it is.
        ...(patch.bell_curve ? { bell_curve: patch.bell_curve } : {}),
      });
      toast.success(done);
      setConfirm(null);
      await load();
    } catch {
      // The API client shows the server's reason. The page keeps what HR typed (e.g. period dates)
      // so it can be corrected and saved again.
      setConfirm(null);
    } finally {
      setBusy(false);
    }
  };

  if (!settings) return null;

  return (
    <div className="flex w-full flex-col [contain:inline-size] lg:h-[calc(100dvh-5rem)]">
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border bg-white">
        <div className="shrink-0 border-b bg-rose-50/70 px-4 py-3">
          <h1 className="text-lg font-semibold text-gray-800">Admin Settings</h1>
        </div>
        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-4">
          <GoalCycle settings={settings} busy={busy} onAsk={setConfirm} />
          <Periods settings={settings} dates={dates} setDates={setDates} busy={busy} onAsk={setConfirm} onSave={save} />
          <BellCurve settings={settings} busy={busy} onSave={save} />
          <EvaluationSettings settings={settings} />
        </div>
      </div>
      <ConfirmDialog confirm={confirm} busy={busy} onClose={() => setConfirm(null)} onConfirm={(c) => save(c.patch, c.done)} />
    </div>
  );
}

function GoalCycle({ settings, busy, onAsk }: { settings: Settings; busy: boolean; onAsk: (c: Confirm) => void }) {
  const step = currentStep(settings);
  const action = nextAction(settings, step);
  const year = settings.goal_open_year;
  const [firstYear, setFirstYear] = useState(FIRST_YEARS[1]);
  const closedRow = settings.rows.find((r) => r.year === year && r.closed);

  return (
    <section className="shrink-0 rounded-lg border">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3">
        <h2 className="font-semibold text-gray-800">Goal Cycle {year}</h2>
        <PlanningSwitch settings={settings} busy={busy} onAsk={onAsk} />
      </div>
      <div className="flex flex-col gap-4 px-4 py-4">
        {step >= 0 && <StepStrip step={step} />}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-md bg-gray-50 px-4 py-3">
          {step === -1 ? (
            <>
              <p className="text-sm text-gray-700">No goal year is open yet. Opening a year starts yearly planning; quarters open later, one at a time.</p>
              <div className="flex items-center gap-2">
                <SelectBox aria-label="Year to open" value={firstYear} onChange={(e) => setFirstYear(e.target.value)} className="w-24">
                  {FIRST_YEARS.map((y) => <option key={y} value={y}>{y}</option>)}
                </SelectBox>
                <button type="button" className={BTN_PRIMARY} disabled={busy} onClick={() => onAsk(openYear(firstYear))}>Open {firstYear}</button>
              </div>
            </>
          ) : action ? (
            <>
              <p className="min-w-0 flex-1 text-sm text-gray-700"><span className="font-medium text-gray-800">Next: </span>{action.message}</p>
              <button type="button" className={BTN_PRIMARY} disabled={busy} onClick={() => onAsk(action)}>{action.label}</button>
            </>
          ) : (
            <p className="text-sm text-gray-700">
              <span className="font-medium text-gray-800">Waiting for the cycle to close. </span>
              After HR uploads the ratings, a super admin closes the {year} cycle in HR Submission. Then {Number(year) + 1} can be opened here.
            </p>
          )}
        </div>
        {closedRow?.remark && <p className="text-xs text-gray-500">Cycle closed: {closedRow.remark.replace(/\n/g, " · ")}</p>}
      </div>
    </section>
  );
}

// Planning can close and reopen during the year, but stays closed once the year-end appraisal starts.
function PlanningSwitch({ settings, busy, onAsk }: { settings: Settings; busy: boolean; onAsk: (c: Confirm) => void }) {
  const year = settings.goal_open_year;
  const on = settings.goal_plan_window_open;
  // During the appraisal planning can still be closed (old settings may have it open), not opened.
  const locked = !year || (settings.enable_yearly_appraisal && !on);
  const toggle = () => onAsk({
    title: on ? "Close yearly planning" : "Open yearly planning",
    label: on ? "Close planning" : "Open planning",
    done: on ? "Yearly planning is closed." : "Yearly planning is open.",
    message: on
      ? `Employees can no longer create a ${year} yearly plan, or change or send a draft. A plan the manager rejected can still be fixed and sent again, and plans already sent can still be approved.`
      : `Employees can create, edit and send their ${year} yearly plans.`,
    patch: { goal_plan_window_open: !on },
  });
  return (
    <div className={`inline-flex items-center gap-2 text-sm ${locked ? "text-gray-400" : "text-gray-700"}`}
      title={!year ? "Open a year first" : settings.enable_yearly_appraisal ? "Closed while the year-end appraisal runs" : undefined}>
      <button type="button" role="switch" aria-checked={on} aria-label="Yearly planning" disabled={locked || busy} onClick={toggle}
        className={`relative h-5 w-9 rounded-full transition disabled:cursor-not-allowed disabled:opacity-50 ${on ? "bg-[#972e26]" : "bg-gray-300"}`}>
        <span className={`absolute top-0.5 size-4 rounded-full bg-white shadow transition-all ${on ? "left-[18px]" : "left-0.5"}`} />
      </button>
      Yearly planning {on ? "open" : "closed"}
    </div>
  );
}

function StepStrip({ step }: { step: number }) {
  return (
    <ol className="flex flex-wrap items-center gap-1 text-sm">
      {STEPS.map((name, i) => {
        const done = i < step || (i === step && i === CLOSED_STEP);
        const current = i === step && !done;
        const tone = current
          ? "border-st-pending-line bg-st-pending-soft font-semibold text-st-pending"
          : done ? "border-st-approved-line bg-st-approved-soft text-st-approved" : "border-gray-200 text-gray-400";
        return (
          <li key={name} className="flex items-center gap-1">
            <span className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 ${tone}`}>
              {done ? <Check className="size-3.5" /> : current ? <span className="size-2 rounded-full bg-st-pending" /> : null}
              {name}
            </span>
            {i < CLOSED_STEP && <span className="text-gray-300">→</span>}
          </li>
        );
      })}
    </ol>
  );
}

function Periods({ settings, dates, setDates, busy, onAsk, onSave }: {
  settings: Settings; dates: Record<string, { from: string; to: string }>;
  setDates: (d: Record<string, { from: string; to: string }>) => void; busy: boolean;
  onAsk: (c: Confirm) => void; onSave: (patch: CyclePatch, done: string) => void;
}) {
  const year = settings.goal_open_year;
  const rows = useMemo(() => [...settings.rows].sort((a, b) => b.quaterly.localeCompare(a.quaterly)), [settings.rows]);
  // Only the open year's dates can change, until its cycle closes. Periods of an earlier year can be
  // removed only when that year was never closed (left-over rows); a closed year keeps its history.
  const closedYears = new Set(settings.rows.filter((r) => r.closed).map((r) => r.year));
  const editable = (r: Row) => r.year === year && !closedYears.has(r.year);
  const removable = (r: Row) => r.year !== year && !closedYears.has(r.year);
  const value = (r: Row) => dates[r.quaterly] ?? { from: r.from, to: r.to };
  const setDate = (r: Row, field: "from" | "to", v: string) => setDates({ ...dates, [r.quaterly]: { ...value(r), [field]: v } });
  const saveDates = () => onSave({ rows: settings.rows.map((r) => ({ ...r, ...(dates[r.quaterly] ?? {}) })) }, "Period dates saved.");
  const remove = (r: Row) => onAsk({
    title: `Remove ${r.quaterly}`, label: "Remove", done: `${r.quaterly} removed.`,
    message: `Only the period row is removed. A period that already has quarter reviews cannot be removed.`,
    patch: { rows: settings.rows.filter((x) => x.quaterly !== r.quaterly) },
  });

  return (
    <section className="flex min-h-48 flex-1 flex-col gap-2">
      <div className="flex shrink-0 items-center justify-between gap-2">
        <h2 className="font-semibold text-gray-800">Periods</h2>
        {Object.keys(dates).length > 0 && (
          <div className="flex gap-2">
            <button type="button" className={BTN_OUTLINE} disabled={busy} onClick={() => setDates({})}>Undo</button>
            <button type="button" className={BTN_PRIMARY} disabled={busy} onClick={saveDates}>Save dates</button>
          </div>
        )}
      </div>
      <div className="min-h-0 flex-1 overflow-auto rounded-lg border">
        <table className="w-full table-fixed text-sm">
          <thead className="sticky top-0 z-10 border-b bg-gray-50 text-xs text-gray-600">
            <tr>
              <th className="w-1/4 px-3 py-2 text-left">Period</th>
              <th className="px-3 py-2 text-left">From</th>
              <th className="px-3 py-2 text-left">To</th>
              <th className="px-3 py-2 text-left">Status</th>
              <th className="w-16 px-3 py-2" />
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && <tr><td colSpan={5} className="p-6 text-center text-gray-500">No periods yet. They are added as quarters open.</td></tr>}
            {rows.map((r) => (
              <tr key={r.quaterly} className="border-b last:border-0">
                <td className="px-3 py-2 font-medium text-gray-800">{r.quaterly}</td>
                {(["from", "to"] as const).map((field) => (
                  <td key={field} className="px-3 py-1.5">
                    {editable(r) ? (
                      <input type="date" aria-label={`${r.quaterly} ${field}`} value={value(r)[field]} min={`${r.year}-01-01`} max={`${r.year}-12-31`}
                        onChange={(e) => setDate(r, field, e.target.value)}
                        className="h-8 rounded-none border-0 border-b border-gray-300 bg-transparent px-1 text-sm focus:border-[#972e26] focus:outline-none" />
                    ) : (
                      <span className="text-gray-600">{formatDate(r[field])}</span>
                    )}
                  </td>
                ))}
                <td className="px-3 py-2"><PeriodStatus row={r} /></td>
                <td className="px-3 py-1 text-right">
                  {removable(r) && (
                    <button type="button" aria-label={`Remove ${r.quaterly}`} title={`Remove ${r.quaterly}`} className={BTN_ICON}
                      disabled={busy} onClick={() => remove(r)}>
                      <Trash2 className="size-4" />
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

// "2027-10-01" -> "01 Oct 2027"
function formatDate(iso: string) {
  const d = new Date(`${iso}T00:00:00`);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
}

function PeriodStatus({ row }: { row: Row }) {
  if (row.closed) return <span className="inline-flex items-center gap-1 text-st-approved" title={row.remark}><Lock className="size-3.5" /> Cycle closed</span>;
  if (row.current) return <span className="font-medium text-st-pending">Current</span>;
  return <span className="text-gray-400">-</span>;
}

// Expected share of employees per rating (1-5), for the Bell Curve in Admin View.
function BellCurve({ settings, busy, onSave }: {
  settings: Settings; busy: boolean; onSave: (patch: CyclePatch, done: string) => void;
}) {
  const saved = (rating: number) => settings.bell_curve.find((r) => Number(r.rating) === rating)?.expected_percentage ?? null;
  const [values, setValues] = useState<Record<number, string>>({});
  const value = (rating: number) => values[rating] ?? (saved(rating) == null ? "" : String(saved(rating)));
  const total = RATINGS.reduce((sum, r) => sum + (Number(value(r)) || 0), 0);
  const changed = Object.keys(values).length > 0;
  const valid = RATINGS.every((r) => Number(value(r) || 0) >= 0) && Math.abs(total - 100) < 0.01;
  const saveCurve = () => onSave(
    { bell_curve: RATINGS.map((rating) => ({ rating, expected_percentage: value(rating) === "" ? 0 : Number(value(rating)) })) },
    "Bell Curve saved.",
  );
  useEffect(() => setValues({}), [settings.bell_curve]);

  return (
    <section className="shrink-0 rounded-lg border px-4 py-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-semibold text-gray-800">Bell Curve</h2>
          <p className="text-xs text-gray-500">Expected % of employees per rating. Admin View draws this line over the actual ratings.</p>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          {RATINGS.map((rating) => (
            <label key={rating} className="flex flex-col gap-1 text-xs text-gray-500">
              <StarRow rating={rating} className="size-2.5" />
              <span className="flex items-center gap-0.5 text-sm text-gray-800">
                <input type="number" inputMode="decimal" min={0} max={100} aria-label={`Rating ${rating} expected %`}
                  value={value(rating)} placeholder="0"
                  onChange={(e) => setValues({ ...values, [rating]: e.target.value })}
                  onKeyDown={(e) => { if (e.key === "-" || e.key === "e") e.preventDefault(); }}
                  className="h-8 w-14 [appearance:textfield] border-0 border-b border-gray-300 bg-transparent px-1 text-right focus:border-[#972e26] focus:outline-none [&::-webkit-inner-spin-button]:appearance-none" />
                %
              </span>
            </label>
          ))}
          <span className={`pb-1 text-sm font-medium ${Math.abs(total - 100) < 0.01 ? "text-st-approved" : "text-st-rejected"}`}>
            Total {Math.round(total * 100) / 100}%
          </span>
          {changed && (
            <>
              <button type="button" className={BTN_OUTLINE} disabled={busy} onClick={() => setValues({})}>Undo</button>
              <button type="button" className={BTN_PRIMARY} disabled={busy || !valid} title={valid ? undefined : "The percentages must total 100%"}
                onClick={saveCurve}>Save Bell Curve</button>
            </>
          )}
        </div>
      </div>
    </section>
  );
}

// Settings of the earlier goal flow: shown for reference, changed in Desk.
function EvaluationSettings({ settings }: { settings: Settings }) {
  const onOff = (v: boolean) => (v ? "On" : "Off");
  const items: [string, string][] = [
    ["Minimum no. of goals", String(settings.min_no_of_goals ?? "-")],
    ["Min value", String(settings.min_value ?? "-")],
    ["Max value", String(settings.max_value ?? "-")],
    ["Goal submission", onOff(settings.enable_goal_submission)],
    ["Goal evaluation", onOff(settings.enable_goal_evaluation)],
  ];
  return (
    <details className="shrink-0 rounded-lg border px-4 py-2 text-sm">
      <summary className="cursor-pointer font-semibold text-gray-800">Evaluation settings <span className="font-normal text-gray-500">(read-only)</span></summary>
      <dl className="mt-3 grid grid-cols-2 gap-x-6 gap-y-2 sm:grid-cols-5">
        {items.map(([label, v]) => (
          <div key={label}><dt className="text-xs text-gray-500">{label}</dt><dd className="text-gray-800">{v}</dd></div>
        ))}
      </dl>
      <p className="mt-3 text-xs text-gray-500">Email template</p>
      <p className="mb-1 max-h-24 overflow-y-auto whitespace-pre-wrap break-words text-gray-700">{settings.email_template || "-"}</p>
    </details>
  );
}

function ConfirmDialog({ confirm, busy, onClose, onConfirm }: {
  confirm: Confirm | null; busy: boolean; onClose: () => void; onConfirm: (c: Confirm) => void;
}) {
  return (
    <Modal isOpen={Boolean(confirm)} onClose={onClose} className="m-4 max-w-md p-6">
      {confirm && (
        <div className="flex flex-col gap-4">
          <h2 className="text-xl font-semibold text-gray-800">{confirm.title}</h2>
          <Notice tone="info" title="What happens" message={confirm.message} />
          <div className="flex gap-2 border-t pt-4">
            <button type="button" className={`${BTN_OUTLINE} w-full`} onClick={onClose}>Cancel</button>
            <button type="button" className={`${BTN_PRIMARY} w-full`} disabled={busy} onClick={() => onConfirm(confirm)}>{confirm.label}</button>
          </div>
        </div>
      )}
    </Modal>
  );
}
