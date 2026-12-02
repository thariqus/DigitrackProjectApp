import { useEffect, useState } from "react";
import { FaStar } from "react-icons/fa";
import Badge from "@/components/ui/badge/Badge";
import Pagination from "../../components/Pagination";
import { useCurrentUser } from "../../hooks/auth";
import frappeClient from "@/utils/frappe-client";

type RatingBand = { stars: number; label: string; definition: string };
type HistoryRow = { year: string; status: string; final_rating: number | null; band: RatingBand | null };

// Done = green, still with a manager or HR = amber, not started yet = grey.
function statusColor(status: string) {
  if (status === "Evaluation Submitted") return "success";
  if (/Review|HR|Evaluation Started|Evaluation Pending|Goal Submitted/.test(status)) return "warning";
  return "light";
}

export default function SelfEvaluationHistory() {
  const { data: currentUser } = useCurrentUser();
  const [rows, setRows] = useState<HistoryRow[]>([]);
  const [currentPage, setCurrentPage] = useState(1);
  const [rowsPerPage, setRowsPerPage] = useState(10);

  useEffect(() => {
    if (!currentUser) return;
    frappeClient.api
      .get("jh_digitrack.api.pms_report.get_self_evaluation_history", { current_user: currentUser })
      .then((res: any) => {
        const assessments = res?.message?.assessments ?? [];
        setRows(
          assessments.map((a: any) => ({
            year: a.year,
            status: a.status,
            final_rating: a.final_rating,
            band: a.final_rating_band ?? null,
          }))
        );
      });
  }, [currentUser]);

  const totalPages = Math.max(1, Math.ceil(rows.length / rowsPerPage));
  const currentRows = rows.slice((currentPage - 1) * rowsPerPage, currentPage * rowsPerPage);
  const handlePageChange = (page: number) => page >= 1 && page <= totalPages && setCurrentPage(page);

  return (
    <div className="flex w-full flex-col [contain:inline-size] lg:h-[calc(100dvh-5rem)]">
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border bg-white">
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b bg-rose-50/70 px-4 py-3">
          <div>
            <h1 className="text-lg font-semibold text-gray-800">My Evaluation History</h1>
            <p className="mt-0.5 text-xs text-gray-500">Your yearly evaluations and the final rating once the cycle is closed.</p>
          </div>
          <span className="text-sm text-gray-600">{rows.length} {rows.length === 1 ? "year" : "years"}</span>
        </div>

        <div className="flex min-h-0 flex-1 flex-col gap-3 p-4">
          <div className="min-h-40 w-full flex-1 overflow-auto rounded-lg border">
            <table className="w-full table-fixed text-sm">
              <thead className="sticky top-0 z-10 border-b bg-gray-50 text-xs text-gray-600">
                <tr>
                  <th className="w-1/4 px-3 py-3 text-left">Year</th>
                  <th className="px-3 py-3 text-left">Status</th>
                  <th className="px-3 py-3 text-left">Final rating</th>
                </tr>
              </thead>
              <tbody>
                {currentRows.length === 0 && (
                  <tr><td colSpan={3} className="p-6 text-center text-gray-500">No evaluations yet</td></tr>
                )}
                {currentRows.map((row) => (
                  <tr key={row.year} className="border-b hover:bg-gray-50">
                    <td className="px-3 py-3 font-medium text-gray-800">{row.year}</td>
                    <td className="px-3 py-3"><Badge size="sm" color={statusColor(row.status)}>{row.status}</Badge></td>
                    <td className="px-3 py-3">
                      {row.final_rating ? (
                        <>
                          <div className="flex items-center gap-2" title={`${row.final_rating} / 5`}>
                            <span className="flex gap-0.5">
                              {[1, 2, 3, 4, 5].map((star) => (
                                <FaStar key={star} className={`size-3.5 ${star <= Math.round(row.final_rating!) ? "text-amber-400" : "text-gray-200"}`} />
                              ))}
                            </span>
                            <span className="text-xs text-gray-600">{row.final_rating} / 5</span>
                            {row.band && <span className="text-xs font-semibold text-gray-800">{row.band.label}</span>}
                          </div>
                          {row.band && <p className="mt-1 text-xs leading-snug text-gray-500">{row.band.definition}</p>}
                        </>
                      ) : (
                        <span className="text-xs text-gray-400">Not released yet</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="shrink-0">
            <Pagination
              rowsPerPage={rowsPerPage}
              setRowsPerPage={setRowsPerPage}
              currentPage={currentPage}
              setCurrentPage={setCurrentPage}
              totalPages={totalPages}
              handlePageChange={handlePageChange}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
