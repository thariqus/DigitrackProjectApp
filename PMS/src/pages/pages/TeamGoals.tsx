import { useState } from "react";
import { useNavigate } from "react-router";
import { Eye, Search } from "lucide-react";
import StatusBadge from "@/components/goalplan/StatusBadge";
import StatusDot from "@/components/goalplan/StatusDot";
import { BTN_ICON } from "@/components/goalplan/fields";
import YearSelect from "@/components/goalplan/YearSelect";
import { useGoalYear, useKeepGoalYear } from "@/hooks/goalYear";
import { useTeamGoals } from "@/hooks/goalplan";

const QUARTERS = ["Q1", "Q2", "Q3", "Q4"];

// Goal Approvals: the manager's team, with what waits for review first.
export default function TeamGoals() {
  const year = useGoalYear();
  const [search, setSearch] = useState("");
  const [needsReviewOnly, setNeedsReviewOnly] = useState(false);
  const { data, isLoading } = useTeamGoals(year);
  // A year already picked stays, even when the team has no plans for it.
  useKeepGoalYear(year ? undefined : data?.year);
  const navigate = useNavigate();

  if (isLoading || !data) return null;

  const term = search.trim().toLowerCase();
  const members = data.members.filter(
    (m) =>
      (!needsReviewOnly || m.needs_review) &&
      (!term || m.employee.toLowerCase().includes(term) || m.employee_name.toLowerCase().includes(term))
  );
  const pendingCount = data.members.filter((m) => m.needs_review).length;

  return (
    <div className="flex w-full flex-col [contain:inline-size] lg:h-[calc(100dvh-5rem)]">
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border bg-white">
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b bg-rose-50/70 px-4 py-3">
          <div className="flex items-center gap-3">
            <h1 className="text-lg font-semibold text-gray-800">Goal Approvals</h1>
            <YearSelect year={data.year} years={data.years} />
          </div>
          <p className="text-xs text-gray-500">
            {pendingCount ? <><span className="font-semibold text-st-pending">{pendingCount}</span> waiting for your review</> : "Nothing waiting for your review"}
          </p>
        </div>

        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4">
          <div className="flex shrink-0 flex-wrap items-center gap-3">
            <label className="flex h-9 w-72 max-w-full items-center gap-2 rounded-md border border-gray-300 px-3">
              <Search className="size-4 text-gray-400" />
              <input className="w-full text-sm focus:outline-none" placeholder="Search by employee ID or name" value={search}
                onChange={(e) => setSearch(e.target.value)} />
            </label>
            <label className="flex cursor-pointer select-none items-center gap-2 text-sm text-gray-600">
              <input type="checkbox" className="accent-[#972e26]" checked={needsReviewOnly} onChange={(e) => setNeedsReviewOnly(e.target.checked)} />
              Needs review only
            </label>
          </div>

          <div className="min-h-40 w-full flex-1 overflow-auto rounded-lg border">
            <table className="w-full min-w-[760px] table-fixed text-sm">
              <thead className="sticky top-0 z-10 border-b bg-gray-50 text-xs text-gray-600">
                <tr>
                  <th className="w-1/4 px-3 py-3 text-left">Employee ID / Name</th>
                  <th className="px-3 py-3 text-left">Designation</th>
                  <th className="px-2 py-3 text-left">Yearly</th>
                  {QUARTERS.map((q) => <th key={q} className="w-12 px-1 py-3 text-center">{q}</th>)}
                  <th className="px-2 py-3 text-left">Last action</th>
                  <th className="w-28 px-3 py-3 text-center">Show preview</th>
                </tr>
              </thead>
              <tbody>
                {members.map((m) => (
                  // A request the manager has not opened yet is dark and bold, with a red eye.
                  // The whole row opens the preview, not only the eye.
                  <tr key={m.employee}
                    className={`border-b ${m.needs_review ? "bg-st-pending-soft/60" : ""} ${m.unseen ? "font-semibold text-gray-900" : ""} ${m.plan ? "cursor-pointer hover:bg-gray-50" : ""}`}
                    onClick={() => m.plan && navigate(`/team-goals/${m.employee}?year=${encodeURIComponent(data.year)}`)}>
                    <td className="px-3 py-2">
                      <p className={`${m.unseen ? "font-bold text-gray-900" : "font-medium text-gray-800"}`}>
                        {m.employee_name}
                        {m.unseen && <span className="ml-2 rounded bg-st-rejected-soft px-1.5 py-0.5 text-[11px] font-semibold text-st-rejected">New</span>}
                      </p>
                      <p className="text-xs text-gray-500">{m.employee}</p>
                    </td>
                    <td className="px-3 py-2 text-gray-700">{m.designation || "-"}</td>
                    <td className="px-2 py-2"><StatusBadge status={m.status} /></td>
                    {QUARTERS.map((q) => (
                      <td key={q} className="px-1 py-2 text-center"><StatusDot status={m.quarters[q]} /></td>
                    ))}
                    <td className="px-2 py-2 text-xs text-gray-500">{m.last_action ? formatDate(m.last_action) : "-"}</td>
                    <td className="px-3 py-2 text-center">
                      <button type="button" aria-label={`Show preview for ${m.employee_name}`}
                        title={m.plan ? (m.unseen ? "New - not opened yet" : "Show preview") : "No yearly plan yet"} disabled={!m.plan}
                        className={`${BTN_ICON} ${m.unseen ? "text-st-rejected hover:text-st-rejected" : "text-gray-400"} disabled:opacity-40`}
                        onClick={(e) => { e.stopPropagation(); navigate(`/team-goals/${m.employee}?year=${encodeURIComponent(data.year)}`); }}>
                        <Eye className="size-5" />
                      </button>
                    </td>
                  </tr>
                ))}
                {!members.length && (
                  <tr><td colSpan={9} className="p-6 text-center text-gray-500">
                    {data.members.length ? "No one matches" : "No one reports to you yet"}
                  </td></tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}

function formatDate(at: string) {
  const date = new Date(at.replace(" ", "T"));
  return Number.isNaN(date.getTime()) ? at : date.toLocaleDateString(undefined, { day: "2-digit", month: "short", year: "numeric" });
}
