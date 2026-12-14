import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Download, FileSpreadsheet, FileText, Search, X } from "lucide-react";
import Pagination from "../../components/Pagination";
import { Modal } from "@/components/ui/modal";
import { BTN_ICON, BTN_PRIMARY, INPUT_CLASS, SelectBox } from "@/components/goalplan/fields";
import { useGoalAssessment, useGoalProgress, EmployeeSummary } from "../../hooks/pmsreports";
import {
  EVALUATION_GROUPS, ReportTable, byOpenWork, formatDate,
  type ReportColumn as Column, type ReportGroup as Group, type ReportRow as Row,
} from "@/components/reports/ReportTable";

type ReportType = "evaluation" | "goal";
type Scope = "team" | "org";

// Goal Setting: where each employee's yearly goals, or one quarter's goals, are.
const GOAL_GROUPS: Group[] = [
  {
    columns: [
      { key: "not_started", label: "Not Started" },
      { key: "working", label: "Working Goals" },
      { key: "pending", label: "Goals Pending" },
      { key: "completed", label: "Goals Completed", tone: "done" },
    ],
  },
];

const REPORT_TYPES: { value: ReportType; label: string }[] = [
  { value: "evaluation", label: "Feedback Evaluation" },
  { value: "goal", label: "Annual Goal Setting" },
];

const DONE_KEY: Record<ReportType, string> = { evaluation: "evaluation_submitted", goal: "completed" };
const STAGES = ["", "Q1", "Q2", "Q3", "Q4"];

export default function Reports() {
  const [reportType, setReportType] = useState<ReportType>("evaluation");
  const [scope, setScope] = useState<Scope>("team");
  const [year, setYear] = useState("");
  const [stage, setStage] = useState(""); // Goal Setting: "" is the yearly goal approval
  const [manager, setManager] = useState("All");
  const [page, setPage] = useState(1);
  const [rowsPerPage, setRowsPerPage] = useState(10);
  const [list, setList] = useState<{ row: Row; column: Column | null } | null>(null);

  const evaluation = useGoalAssessment(year, scope);
  const goal = useGoalProgress(reportType === "goal" && !!year, year, stage, scope);
  const baseYear = evaluation.baseYear;
  useEffect(() => { if (baseYear && !year) setYear(baseYear); }, [baseYear, year]);
  useEffect(() => { setPage(1); setManager("All"); }, [scope, reportType]);

  const rows = (reportType === "goal" ? goal.rows : evaluation.managers) as unknown as Row[];
  const loading = reportType === "goal" ? goal.loading : evaluation.loading;
  const groups = reportType === "goal" ? GOAL_GROUPS : EVALUATION_GROUPS;
  const doneKey = DONE_KEY[reportType];

  const years = useMemo(
    () => Array.from(new Set([...evaluation.periods.map((p) => p.year), ...goal.years])).filter(Boolean).sort().reverse(),
    [evaluation.periods, goal.years]
  );
  // The report is yearly: its period runs from the year's first quarter start to its last quarter end.
  const yearPeriods = evaluation.periods.filter((p) => p.year === year);
  const from = yearPeriods.map((p) => p.from_date).filter(Boolean).sort()[0];
  const to = yearPeriods.map((p) => p.to_date).filter(Boolean).sort().slice(-1)[0];

  const shown = rows.filter((r) => manager === "All" || r.manager_name === manager).sort(byOpenWork(doneKey));
  const totalPages = Math.max(1, Math.ceil(shown.length / rowsPerPage));
  useEffect(() => { if (page > totalPages) setPage(1); }, [page, totalPages]);
  const pageRows = shown.slice((page - 1) * rowsPerPage, page * rowsPerPage);
  const filtered = manager !== "All" || year !== baseYear || stage !== "";

  const download = () => {
    if (!shown.length) return toast.error("There is nothing to download in this view.");
    window.open(
      `/api/method/jh_digitrack.api.report_download.download_excel?year=${year}&filter_manager=${encodeURIComponent(manager)}&view_type=${scope}`,
      "_blank"
    );
  };

  return (
    <div className="flex w-full flex-col [contain:inline-size] lg:h-[calc(100dvh-5rem)]">
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border bg-white">
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b bg-rose-50/70 px-4 py-3">
          <h1 className="text-lg font-semibold text-gray-800">Reports</h1>
          <div className="flex items-center gap-4">
            {/* Team: your direct reports. Org: the managers below you. One is always ticked. */}
            {(["team", "org"] as const).map((s) => (
              <label key={s} className="flex cursor-pointer items-center gap-1.5 text-sm text-gray-700">
                <input type="checkbox" checked={scope === s} onChange={() => setScope(s)} className="size-4 accent-[#972e26]" />
                {s === "team" ? "Team" : "Org"}
              </label>
            ))}
            {reportType === "evaluation" && (
              <button type="button" className={BTN_PRIMARY} onClick={download}>
                <Download className="size-4" /> Download
              </button>
            )}
          </div>
        </div>

        <div className="flex shrink-0 flex-wrap items-end gap-4 px-4 pt-3">
          <SelectBox aria-label="Year" value={year} onChange={(e) => setYear(e.target.value)} className="w-24">
            {years.map((y) => <option key={y} value={y}>{y}</option>)}
          </SelectBox>
          {reportType === "goal" && (
            // "--" is the yearly goal approval; Q1-Q4 are the quarterly goal approvals.
            <SelectBox aria-label="Yearly goals or quarter" value={stage} onChange={(e) => setStage(e.target.value)} className="w-24">
              {STAGES.map((s) => <option key={s} value={s}>{s || "--"}</option>)}
            </SelectBox>
          )}
          {/* Team is one row (you); the manager filter is for Org, where there is a row per manager. */}
          {scope === "org" && (
          <SelectBox aria-label="Manager" value={manager} onChange={(e) => setManager(e.target.value)} className="w-56">
            <option value="All">All managers</option>
            {[...rows].sort((a, b) => a.manager_name.localeCompare(b.manager_name)).map((r) => (
              <option key={r.manager_code} value={r.manager_name}>{r.manager_name}</option>
            ))}
          </SelectBox>
          )}
          {from && to && <p className="pb-1.5 text-xs text-gray-500">Period: {formatDate(from)} – {formatDate(to)}</p>}
          <div role="radiogroup" aria-label="Report" className="flex items-center gap-4 pb-1">
            {REPORT_TYPES.map((r) => (
              <label key={r.value} className="flex cursor-pointer items-center gap-1.5 text-sm text-gray-700">
                <input type="radio" name="report-type" value={r.value} checked={reportType === r.value}
                  onChange={() => setReportType(r.value)} className="size-4 accent-[#972e26]" />
                {r.label}
              </label>
            ))}
          </div>
          {filtered && (
            <button type="button" className="inline-flex items-center gap-1 pb-1.5 text-xs font-medium text-[#972e26] hover:underline"
              onClick={() => { setYear(baseYear); setStage(""); setManager("All"); }}>
              <X className="size-3.5" /> Clear filters
            </button>
          )}
        </div>

        <div className="flex min-h-0 flex-1 flex-col gap-2 p-4">
          <div className="min-h-40 flex-1 overflow-auto rounded-lg border">
            <ReportTable groups={groups} rows={pageRows} doneKey={doneKey} loading={loading}
              onOpen={(row, column) => setList({ row, column })} />
          </div>
          <div className="shrink-0">
            <Pagination rowsPerPage={rowsPerPage} setRowsPerPage={setRowsPerPage} currentPage={page} setCurrentPage={setPage}
              totalPages={totalPages} handlePageChange={(p) => setPage(Math.max(1, Math.min(p, totalPages)))} />
          </div>
        </div>
      </div>
      <EmployeeList open={list} year={year} onClose={() => setList(null)} />
    </div>
  );
}

// The employees behind a count. A submitted evaluation downloads as PDF; submitted goals as Excel.
function EmployeeList({ open, year, onClose }: { open: { row: Row; column: Column | null } | null; year: string; onClose: () => void }) {
  const [search, setSearch] = useState("");
  useEffect(() => setSearch(""), [open]);
  const key = open?.column?.key;
  const employees = ((open && (key ? open.row[`${key}_employees`] : open.row.employees_under_manager)) ?? []) as EmployeeSummary[];
  const shown = employees.filter((e) => `${e.employee_name} ${e.employee_code}`.toLowerCase().includes(search.toLowerCase()));
  const file = key === "evaluation_submitted" ? "pdf" : key === "goals_submitted" ? "excel" : null;
  const openFile = (code: string) =>
    window.open(`/api/method/jh_digitrack.api.report_download.download_self_evaluation_${file}?year=${year}&employee_code=${code}`, "_blank");

  return (
    <Modal isOpen={Boolean(open)} onClose={onClose} className="m-4 max-w-md p-6">
      {open && (
        <div className="flex max-h-[75vh] flex-col gap-3">
          <div className="pr-8">
            <h2 className="text-lg font-semibold text-gray-800">{open.row.manager_name}</h2>
            <p className="text-sm text-gray-500">{open.column ? [open.column.group, open.column.label].filter(Boolean).join(" · ") : "Employees"} · {employees.length}</p>
          </div>
          <div className="relative shrink-0">
            <Search className="pointer-events-none absolute left-1 top-1/2 size-4 -translate-y-1/2 text-gray-400" />
            <input className={`${INPUT_CLASS} pl-7`} placeholder="Search employee" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          <ul className="min-h-0 flex-1 divide-y overflow-y-auto rounded-md border">
            {shown.length === 0 && <li className="p-6 text-center text-sm text-gray-500">No employees found.</li>}
            {shown.map((e) => (
              <li key={e.employee_code} className="flex items-center justify-between gap-2 px-3 py-2 text-sm">
                <span className="min-w-0 truncate text-gray-800">{e.employee_name} <span className="text-gray-500">({e.employee_code})</span></span>
                {file && (
                  <button type="button" className={BTN_ICON} title={file === "pdf" ? "Download PDF" : "Download Excel"} onClick={() => openFile(e.employee_code)}>
                    {file === "pdf" ? <FileText className="size-4" /> : <FileSpreadsheet className="size-4" />}
                  </button>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </Modal>
  );
}
