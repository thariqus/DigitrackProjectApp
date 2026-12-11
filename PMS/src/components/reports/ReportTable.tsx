// The manager report table shared by Manager > View and Admin > View: one row per manager,
// a count per column (clicking it opens those employees) and a progress bar.

// A report row: one manager, a count and an employee list per column ("<key>" and "<key>_employees").
export type ReportRow = { manager_code: string; manager_name: string; employee_count: number } & Record<string, unknown>;
export type ReportColumn = { key: string; label: string; tone?: "done"; group?: string };
// A labelled group shows its name above its columns; an unlabelled group's columns stand alone.
export type ReportGroup = { label?: string; columns: ReportColumn[] };

// Where each employee's yearly evaluation is. Each employee is in one column.
export const EVALUATION_GROUPS: ReportGroup[] = [
  { label: "Goals", columns: [{ key: "goals_pending", label: "Not Started" }, { key: "goals_started", label: "Started" }, { key: "goals_submitted", label: "Submitted" }] },
  { label: "Reporting Manager", columns: [{ key: "rpt_manager_started", label: "Started" }, { key: "rpt_manager_submitted", label: "Submitted" }] },
  { label: "Functional Manager", columns: [{ key: "fm_manager_started", label: "Started" }, { key: "fm_manager_submitted", label: "Submitted" }] },
  { label: "Skip Level Manager", columns: [{ key: "sm_manager_started", label: "Started" }, { key: "sm_manager_submitted", label: "Submitted" }] },
  { label: "HR", columns: [{ key: "evaluation_started", label: "Started" }, { key: "evaluation_submitted", label: "Submitted", tone: "done" }] },
];

// "2027-01-01" -> "01 Jan 2027"
export const formatDate = (iso?: string | null) =>
  iso ? new Date(`${iso}T00:00:00`).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }) : "";

export const isDone = (row: ReportRow, doneKey: string) => row.employee_count > 0 && Number(row[doneKey] ?? 0) >= row.employee_count;

// Managers with work still open first, then by name.
export const byOpenWork = (doneKey: string) => (a: ReportRow, b: ReportRow) =>
  Number(isDone(a, doneKey)) - Number(isDone(b, doneKey)) || (a.manager_name || "").localeCompare(b.manager_name || "");

const HEAD = "border-b bg-gray-50 px-2 py-2 font-medium align-bottom";

// lead: columns before Employees. progress: the Progress bar column.
// flagOpen: the manager's name in red while their team's work is open (the Admin report's marker).
// emptyText: what an empty table says.
export function ReportTable({
  groups, rows, doneKey, loading, onOpen, lead = [], employeesLabel = "Employees", progress = true, flagOpen = false,
  emptyText = "No employees in this view.",
}: {
  groups: ReportGroup[];
  rows: ReportRow[];
  doneKey: string;
  loading: boolean;
  onOpen: (row: ReportRow, column: ReportColumn | null) => void;
  lead?: ReportColumn[];
  employeesLabel?: string;
  progress?: boolean;
  flagOpen?: boolean;
  emptyText?: string;
}) {
  const columns = [...lead, ...groups.flatMap((g) => g.columns.map((c) => ({ ...c, group: g.label })))];
  const grouped = groups.some((g) => g.label);
  const span = grouped ? 2 : 1; // header rows
  const leadCells = (row: ReportRow) =>
    lead.map((c) => (
      <td key={c.key} className="px-2 py-2 text-right">
        <Count value={Number(row[c.key] ?? 0)} tone={c.tone} onClick={() => onOpen(row, c)} />
      </td>
    ));
  return (
    // Wide enough that every column header fits; the box scrolls sideways when the window is narrower.
    <table className="w-full table-fixed text-sm" style={{ minWidth: 160 + (progress ? 128 : 0) + (columns.length + 1) * 68 }}>
      <colgroup>
        <col className="w-40" />
        <col />
        {columns.map((c) => <col key={c.key} />)}
        {progress && <col className="w-32" />}
      </colgroup>
      <thead className="sticky top-0 z-10 text-xs text-gray-600">
        <tr>
          <th rowSpan={span} className={`${HEAD} text-left`}>Manager</th>
          {lead.map((c) => <th key={c.key} rowSpan={span} className={`${HEAD} text-right`}>{c.label}</th>)}
          <th rowSpan={span} className={`${HEAD} text-right`}>{employeesLabel}</th>
          {groups.map((g) =>
            g.label ? (
              <th key={g.label} colSpan={g.columns.length} className={`${HEAD} border-l text-center text-gray-700`}>{g.label}</th>
            ) : (
              g.columns.map((c) => <th key={c.key} rowSpan={span} className={`${HEAD} text-right`}>{c.label}</th>)
            )
          )}
          {progress && <th rowSpan={span} className={`${HEAD} border-l text-left`}>Progress</th>}
        </tr>
        {grouped && (
          <tr>
            {groups.filter((g) => g.label).map((g) =>
              g.columns.map((c, i) => (
                <th key={c.key} className={`${HEAD} text-right ${i === 0 ? "border-l" : ""}`}>{c.label}</th>
              ))
            )}
          </tr>
        )}
      </thead>
      <tbody>
        {rows.length === 0 && (
          <tr><td colSpan={columns.length + 2 + (progress ? 1 : 0)} className="p-8 text-center text-gray-500">{loading ? "Loading..." : emptyText}</td></tr>
        )}
        {rows.map((row) => (
          <tr key={row.manager_code} className="border-b hover:bg-gray-50">
            <td
              className={`truncate px-2 py-2 font-medium ${flagOpen && Number(row[doneKey] ?? 0) < row.employee_count ? "text-st-rejected" : "text-gray-800"}`}
              title={row.manager_name}
            >
              {row.manager_name}
            </td>
            {leadCells(row)}
            <td className="px-2 py-2 text-right"><Count value={row.employee_count} onClick={() => onOpen(row, null)} /></td>
            {groups.map((g) =>
              g.columns.map((c, i) => (
                <td key={c.key} className={`px-2 py-2 text-right ${g.label && i === 0 ? "border-l" : ""}`}>
                  <Count value={Number(row[c.key] ?? 0)} tone={c.tone} onClick={() => onOpen(row, { ...c, group: g.label })} />
                </td>
              ))
            )}
            {progress && <td className="border-l px-2 py-2"><Progress done={Number(row[doneKey] ?? 0)} total={row.employee_count} /></td>}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

// A count opens its employees; 0 is shown quietly.
function Count({ value, tone, onClick }: { value: number; tone?: "done"; onClick: () => void }) {
  if (!value) return <span className="text-gray-300">0</span>;
  return (
    <button type="button" onClick={onClick}
      className={`rounded px-1.5 font-semibold hover:underline ${tone === "done" ? "text-st-approved" : "text-gray-800"}`}>
      {value}
    </button>
  );
}

function Progress({ done, total }: { done: number; total: number }) {
  const pct = total ? Math.round((done / total) * 100) : 0;
  return (
    <div className="flex items-center gap-2" title={`${done} of ${total} done`}>
      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-gray-200">
        <div className={`h-full rounded-full ${pct === 100 ? "bg-st-approved" : "bg-st-pending"}`} style={{ width: `${pct}%` }} />
      </div>
      <span className="w-10 text-right text-xs text-gray-600">{done}/{total}</span>
    </div>
  );
}
