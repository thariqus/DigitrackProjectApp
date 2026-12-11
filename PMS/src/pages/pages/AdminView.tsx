import { useEffect, useMemo, useState } from "react";
import { BarChart3, Download, FileSpreadsheet, FileText, Mail, Search, X } from "lucide-react";
import { Modal } from "@/components/ui/modal";
import { BTN_ICON, BTN_OUTLINE, BTN_PRIMARY, INPUT_CLASS, SelectBox } from "@/components/goalplan/fields";
import {
  ReportTable, byOpenWork, formatDate,
  type ReportColumn, type ReportGroup, type ReportRow,
} from "@/components/reports/ReportTable";
import Pagination from "../../components/Pagination";
import BellCurveModal from "../../components/BellCurveModal";
import { useCurrentUser } from "../../hooks/auth";
import frappeClient from "@/utils/frappe-client";
import { toast } from "sonner";
import GoalPreviewDialog, { PreviewGoalsButton } from "@/components/goalplan/GoalPreviewDialog";

interface EmployeeSummary {
  employee_code: string;
  employee_name: string;
  // Only present on not_participating_employees
  pms_employee?: number;
  yearly_appraisal_employee?: number;
  // Only present on employees_under_manager
  evaluation_started?: boolean;
}

type ParticipationFlags = Pick<EmployeeSummary, "pms_employee" | "yearly_appraisal_employee">;

interface ManagerSummary {
  manager_email: string;
  manager_name: string;
  manager_code: string;
  department?: string;
  employee_count: number;

  not_participating: number;
  not_participating_employees: EmployeeSummary[];

  // goals_pending: number;
  // goals_pending_employees: EmployeeSummary[];

  goals_started: number;
  goals_started_employees: EmployeeSummary[];

  goals_submitted: number;
  goals_submitted_employees: EmployeeSummary[];

  // evaluation_pending: number;
  // evaluation_pending_employees: EmployeeSummary[];
  rpt_manager_started: number;
  rpt_manager_submitted: number;

  fm_manager_started: number;
  fm_manager_submitted: number;

  sm_manager_started: number;
  sm_manager_submitted: number;
  evaluation_started: number;
  evaluation_started_employees: EmployeeSummary[];

  evaluation_submitted: number;
  evaluation_submitted_employees: EmployeeSummary[];

  employees_under_manager: EmployeeSummary[];
}

// Admin > View: its own report, the same columns as before the restyle.
const NOT_PARTICIPATING: ReportColumn[] = [{ key: "not_participating", label: "Not Participating" }];
const ADMIN_GROUPS: ReportGroup[] = [
  {
    columns: [
      { key: "goals_started", label: "Goals Started" },
      { key: "goals_submitted", label: "Goals Submitted" },
      { key: "rpt_manager_started", label: "RPT Mgr Started" },
      { key: "rpt_manager_submitted", label: "RPT Mgr Submitted" },
      { key: "fm_manager_started", label: "FM Mgr Started" },
      { key: "fm_manager_submitted", label: "FM Mgr Submitted" },
      { key: "sm_manager_started", label: "SM Mgr Started" },
      { key: "sm_manager_submitted", label: "SM Mgr Submitted" },
      { key: "evaluation_started", label: "HR Started" },
      { key: "evaluation_submitted", label: "HR Submitted" },
    ],
  },
];

function AdminView() {
  const { data: currentUser } = useCurrentUser();

  const [managers, setManagers] = useState<ManagerSummary[]>([]);
  const [loading, setLoading] = useState<boolean>(false);

  const [baseYear, setBaseYear] = useState("");
  const [selectedYear, setSelectedYear] = useState("");
  // HR's look at an employee's yearly and quarterly goals, from the evaluation lists.
  const [preview, setPreview] = useState<{ code: string; name: string } | null>(null);

  const [selectedManager, setSelectedManager] = useState("All");
  const [selectedDepartment, setSelectedDepartment] = useState("All");


  const [currentPage, setCurrentPage] = useState(1);
  const [rowsPerPage, setRowsPerPage] = useState(10);

  const [openModal, setOpenModal] = useState(false);
  const [modalType, setModalType] = useState("");
  const [selectedModalManager, setSelectedModalManager] =
    useState<ManagerSummary | null>(null);
  const [employeeSearch, setEmployeeSearch] = useState("");
  const [modalLabel, setModalLabel] = useState("");
  // Checkbox state for the Not Participating modal, keyed by employee_code
  const [participation, setParticipation] = useState<Record<string, ParticipationFlags>>({});
  // Employees ticked as "Not Participating" in the No. of Employees modal
  const [markedNotParticipating, setMarkedNotParticipating] = useState<Record<string, boolean>>({});
  const [savingParticipation, setSavingParticipation] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [showBellCurve, setShowBellCurve] = useState(false);


  const reportMode = "admin";

  const isDownloadable =
    modalType === "evaluation_submitted" || modalType === "goals_submitted";
  const [fromDate, setFromDate] = useState<string | null>(null);
  const [toDate, setToDate] = useState<string | null>(null);

  const [yearMeta, setYearMeta] = useState<any[]>([]);

  useEffect(() => {
    if (!currentUser) return;

    const fetchData = async () => {
      try {
        setLoading(true);

        // No year on the first load: the server answers for the Goal Plan Open Year.
        const res = await frappeClient.api.get(
          "jh_digitrack.api.pms_report.get_goal_assessment_summary_admin",
          { manager: currentUser, ...(selectedYear ? { year: selectedYear } : {}) }
        );

        const apiManagers = res?.message?.message || [];
        const yearFromApi = res?.message?.current_year || "";

        const yearsFromApi = res?.message?.years || [];
        setYearMeta(yearsFromApi);
        setYears(yearsFromApi.map((y: any) => y.year));
        const selectedYearObj =
          yearsFromApi.find((y: any) => y.year === yearFromApi);

        const fromDateFromApi = selectedYearObj?.from_date || null;
        const toDateFromApi = selectedYearObj?.to_date || null;


        setFromDate(fromDateFromApi);
        setToDate(toDateFromApi);

        const normalized = (apiManagers || []).map((m: any) => ({
          ...m,
          department: m.department || "Unknown",
          employees_under_manager: m.employees_under_manager || [],
          not_participating: m.not_participating || 0,
          not_participating_employees: m.not_participating_employees || [],
          goals_pending_employees: m.goals_pending_employees || [],
          goals_started_employees: m.goals_started_employees || [],
          goals_submitted_employees: m.goals_submitted_employees || [],
          evaluation_pending_employees: m.evaluation_pending_employees || [],
          evaluation_started_employees: m.evaluation_started_employees || [],
          evaluation_submitted_employees:
            m.evaluation_submitted_employees || [],
        }));

        setManagers(normalized);

        if (!baseYear && yearFromApi) {
          setBaseYear(yearFromApi);
          setSelectedYear(yearFromApi);
        }
      } catch (err) {
        console.error("Failed to fetch admin report", err);
      } finally {
        setLoading(false);
      }
    };

    fetchData();
  }, [currentUser, reloadKey, selectedYear]);
  useEffect(() => {
    if (!selectedYear) return;

    // The whole year: first From to last To of its periods (ISO dates sort as text).
    const periods = yearMeta.filter((y: any) => y.year === selectedYear);
    const starts = periods.map((y: any) => y.from_date).filter(Boolean).sort();
    const ends = periods.map((y: any) => y.to_date).filter(Boolean).sort();

    setFromDate(starts[0] || null);
    setToDate(ends[ends.length - 1] || null);
  }, [selectedYear, yearMeta]);



 

  // Filter by manager name and department
  const filteredManagers = useMemo(() => {
    return managers.filter((m) => {
      if (
        selectedManager !== "All" &&
        selectedManager !== "" &&
        (m.manager_name || "").toLowerCase() !== selectedManager.toLowerCase()
      )
        return false;

      if (selectedDepartment !== "All" && m.department !== selectedDepartment) return false;

      return true;
    });
  }, [managers, selectedManager, selectedDepartment]);

  const departments = useMemo(
    () => Array.from(new Set(managers.map((m) => m.department).filter((d): d is string => Boolean(d)))).sort((a, b) => a.localeCompare(b)),
    [managers]
  );

  // Sort managers
  const sortedManagers = useMemo(
    () => [...filteredManagers].sort((a, b) => byOpenWork("evaluation_submitted")(a as unknown as ReportRow, b as unknown as ReportRow)),
    [filteredManagers]
  );


  const totalPages = Math.max(1, Math.ceil(sortedManagers.length / rowsPerPage));

  
  useEffect(() => {
    setCurrentPage((prev) => {
      if (prev > totalPages) return totalPages;
      if (prev < 1) return 1;
      return prev;
    });
  }, [totalPages]);


  // Reset page to 1 when user changes filters or rowsPerPage
  useEffect(() => {
    setCurrentPage(1);
  }, [selectedManager, selectedDepartment, selectedYear, rowsPerPage]);

  
  const currentRows = useMemo(() => {
    const startIndex = (currentPage - 1) * rowsPerPage;
    if (startIndex >= sortedManagers.length) return [];
    return sortedManagers.slice(startIndex, startIndex + rowsPerPage);
  }, [sortedManagers, currentPage, rowsPerPage]);

 

  
  const [years, setYears] = useState<string[]>([]);

  
  const handlePageChange = (page: number) => {
    const p = Math.max(1, Math.min(page, totalPages));
    setCurrentPage(p);
  };

  // Clear filters
  const clearFilters = () => {
    setSelectedManager("All");
    setSelectedDepartment("All");
    setSelectedYear(baseYear);
    setCurrentPage(1);
  };

  // Modal helpers
  const openCountModal = (manager: ManagerSummary, type: string) => {
    setSelectedModalManager(manager);
    setModalType(type);
    setEmployeeSearch("");
    if (type === "not_participating") {
      setParticipation(
        Object.fromEntries(
          manager.not_participating_employees.map((e) => [e.employee_code, normalizeParticipation(e)])
        )
      );
    }
    if (type === "employees") {
      setMarkedNotParticipating({});
    }
    setOpenModal(true);
  };

  // Yearly Appraisal only applies to PMS employees, so it is off whenever PMS Employee is off
  const normalizeParticipation = (flags: ParticipationFlags): ParticipationFlags => ({
    pms_employee: flags.pms_employee ? 1 : 0,
    yearly_appraisal_employee: flags.pms_employee && flags.yearly_appraisal_employee ? 1 : 0,
  });

  const toggleParticipation = (empCode: string, field: keyof ParticipationFlags) => {
    setParticipation((prev) => ({
      ...prev,
      [empCode]: normalizeParticipation({ ...prev[empCode], [field]: prev[empCode]?.[field] ? 0 : 1 }),
    }));
  };

  const handleSaveParticipation = async () => {
    if (!selectedModalManager) return;

    const updates =
      modalType === "employees"
        ? Object.keys(markedNotParticipating)
            .filter((code) => markedNotParticipating[code])
            .map((code) => ({ employee_code: code, pms_employee: 0, yearly_appraisal_employee: 0 }))
        : selectedModalManager.not_participating_employees
            .filter((e) => {
              const flags = participation[e.employee_code];
              const original = normalizeParticipation(e);
              return (
                flags &&
                (flags.pms_employee !== original.pms_employee ||
                  flags.yearly_appraisal_employee !== original.yearly_appraisal_employee)
              );
            })
            .map((e) => ({ employee_code: e.employee_code, ...participation[e.employee_code] }));

    if (updates.length === 0) {
      toast.info("No changes to save.");
      return;
    }

    try {
      setSavingParticipation(true);
      const res = await frappeClient.api.post("jh_digitrack.api.pms_report.update_pms_participation", { updates });
      // frappe-client's interceptor already toasts server errors and resolves with undefined
      if (!res?.message) return;
      toast.success(`Saved ${res.message.updated} ${res.message.updated === 1 ? "employee" : "employees"}.`);
      setOpenModal(false);
      setReloadKey((k) => k + 1);
    } catch (err) {
      console.error("Failed to update PMS participation", err);
      toast.error("Failed to save. Please contact admin.");
    } finally {
      setSavingParticipation(false);
    }
  };

  const getEmployeeList = (): EmployeeSummary[] => {
    if (!selectedModalManager) return [];

    if (modalType === "employees") {
      return selectedModalManager.employees_under_manager || [];
    }

    return (
      (selectedModalManager as any)[`${modalType}_employees`] || []
    );
  };

  const renderCountCell = (
    count: number,
    manager: ManagerSummary,
    type: string
  ) =>
    count > 0 ? (
      <span
        className="underline cursor-pointer"
        onClick={() => openCountModal(manager, type)}
      >
        {count}
      </span>
    ) : (
      <span>{count}</span>
    );

  const handleEmployeePdfDownload = (e: React.MouseEvent, empCode: string) => {
    e.stopPropagation();
    window.open(
      `/api/method/jh_digitrack.api.report_download.download_self_evaluation_pdf?employee_code=${empCode}&year=${selectedYear}`,
      "_blank"
    );
  };

  const handleEmployeeExcelDownload = (e: React.MouseEvent, empCode: string) => {
    e.stopPropagation();
    window.open(
      `/api/method/jh_digitrack.api.report_download.download_self_evaluation_excel?employee_code=${empCode}&year=${selectedYear}`,
      "_blank"
    );
  };
  const getManagersWithPendingEvaluations = () => {
    return filteredManagers.filter(
      (m) => m.evaluation_submitted < m.employee_count
    );
  };
  const handleSendEmail = async () => {
    const pendingManagers = getManagersWithPendingEvaluations();
    pendingManagers.forEach((m, index) => {
 
    });
    if (pendingManagers.length === 0) {
      alert("No managers with pending evaluations.");
      return;
    }
    const managerWord = pendingManagers.length === 1 ? "manager" : "managers";

    const confirmSend = window.confirm(
      `Sending email to ${pendingManagers.length} ${managerWord} with pending actions. Do you want to continue?`
    );
    if (!confirmSend) return;
    const emails = pendingManagers
      .filter((m) => m.manager_email)
      .map((m) => [m.manager_email, m.manager_name]); 

    try {
      let res;
      try {
        res = await frappeClient.api.post(
          "jh_digitrack.api.pms_report.send_pending_evaluation_emails",
          {
            emails,
            year: selectedYear,
            cc_email: currentUser,
          }
        );
      } catch (innerErr: any) {
        console.error("Internal API client error:", innerErr);
        throw new Error("Failed to send emails. Please contact admin.");
      }

      console.log("Send Email response:", res);
      alert("Emails sent successfully.");
    } catch (error: any) {
      console.error("Error sending PMS emails:", error);
      alert(error.message || "Failed to send emails. Please contact admin.");
    }

  };

  const employeeList = getEmployeeList().filter((e) =>
    `${e.employee_name} ${e.employee_code}`.toLowerCase().includes(employeeSearch.toLowerCase())
  );
  const editsParticipation = modalType === "not_participating" || modalType === "employees";
  const filtered = selectedManager !== "All" || selectedDepartment !== "All" || (baseYear && selectedYear !== baseYear);

  return (
    <div className="flex w-full flex-col [contain:inline-size] lg:h-[calc(100dvh-5rem)]">
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border bg-white">
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b bg-rose-50/70 px-4 py-3">
          <div>
            <h1 className="text-lg font-semibold text-gray-800">Reports</h1>
            <p className="mt-0.5 text-xs text-gray-500">Evaluation progress of every manager's team.</p>
          </div>
          <div className="flex items-center gap-2">
            <button type="button" className={BTN_OUTLINE} onClick={() => setShowBellCurve(true)}>
              <BarChart3 className="size-4" /> Bell Curve
            </button>
            <button type="button" className={BTN_OUTLINE} onClick={handleSendEmail}>
              <Mail className="size-4" /> Send Email
            </button>
            <button
              type="button"
              className={BTN_PRIMARY}
              onClick={() => {
                if (sortedManagers.length === 0) {
                  toast.error("There is nothing to download in this view.");
                  return;
                }
                window.open(
                  `/api/method/jh_digitrack.api.report_download.download_excel?year=${selectedYear}&filter_manager=${encodeURIComponent(
                    selectedManager
                  )}&view_type=${reportMode}`,
                  "_blank"
                );
              }}
            >
              <Download className="size-4" /> Download
            </button>
          </div>
        </div>

        <div className="flex shrink-0 flex-wrap items-end gap-4 px-4 pt-3">
          <SelectBox aria-label="Year" value={selectedYear} onChange={(e) => setSelectedYear(e.target.value)} className="w-24">
            {years.map((year) => <option key={year} value={year}>{year}</option>)}
          </SelectBox>
          <SelectBox aria-label="Manager" value={selectedManager} onChange={(e) => setSelectedManager(e.target.value)} className="w-56">
            <option value="All">All managers</option>
            {[...managers]
              .sort((a, b) => (a.manager_name || "").localeCompare(b.manager_name || ""))
              .map((m) => <option key={m.manager_code} value={m.manager_name}>{m.manager_name}</option>)}
          </SelectBox>
          <SelectBox aria-label="Department" value={selectedDepartment} onChange={(e) => setSelectedDepartment(e.target.value)} className="w-48">
            <option value="All">All departments</option>
            {departments.map((d) => <option key={d} value={d}>{d}</option>)}
          </SelectBox>
          {fromDate && toDate && <p className="pb-1.5 text-xs text-gray-500">Period: {formatDate(fromDate)} – {formatDate(toDate)}</p>}
          {filtered && (
            <button type="button" className="inline-flex items-center gap-1 pb-1.5 text-xs font-medium text-[#972e26] hover:underline" onClick={clearFilters}>
              <X className="size-3.5" /> Clear filters
            </button>
          )}
        </div>

        <div className="flex min-h-0 flex-1 flex-col gap-2 p-4">
          <div className="min-h-40 flex-1 overflow-auto rounded-lg border">
            <ReportTable
              groups={ADMIN_GROUPS}
              lead={NOT_PARTICIPATING}
              employeesLabel="No. of Employees"
              progress={false}
              flagOpen
              emptyText={managers.length === 0
                ? "No employees are assigned to your admin view. Ask HR to add them in PMS Admin Access List."
                : "No managers match the filters."}
              rows={currentRows as unknown as ReportRow[]}
              doneKey="evaluation_submitted"
              loading={loading}
              onOpen={(row, column) => {
                setModalLabel(column ? [column.group, column.label].filter(Boolean).join(" · ") : "Employees");
                openCountModal(row as unknown as ManagerSummary, column?.key ?? "employees");
              }}
            />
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

      {/* The employees behind a count. Employees / Not Participating also set who takes part in PMS. */}
      <Modal isOpen={openModal && !!selectedModalManager} onClose={() => setOpenModal(false)} className="m-4 max-w-xl p-6">
        {selectedModalManager && (
          <div className="flex max-h-[75vh] flex-col gap-3">
            <div className="pr-8">
              <h2 className="text-lg font-semibold text-gray-800">{selectedModalManager.manager_name}</h2>
              <p className="text-sm text-gray-500">{modalLabel} · {getEmployeeList().length}</p>
            </div>
            <div className="relative shrink-0">
              <Search className="pointer-events-none absolute left-1 top-1/2 size-4 -translate-y-1/2 text-gray-400" />
              <input className={`${INPUT_CLASS} pl-7`} placeholder="Search employee" value={employeeSearch} onChange={(e) => setEmployeeSearch(e.target.value)} />
            </div>
            <ul className="min-h-0 flex-1 divide-y overflow-y-auto rounded-md border">
              {employeeList.length === 0 && <li className="p-6 text-center text-sm text-gray-500">No employees found.</li>}
              {employeeList.map((emp) => (
                <li key={emp.employee_code} className="flex items-center gap-3 px-3 py-2 text-sm">
                  <span className="min-w-0 flex-1 truncate text-gray-800">
                    {emp.employee_name} <span className="text-gray-500">({emp.employee_code})</span>
                  </span>
                  {(modalType === "evaluation_started" || modalType === "evaluation_submitted") && (
                    <PreviewGoalsButton onClick={() => setPreview({ code: emp.employee_code, name: emp.employee_name })} />
                  )}
                  {isDownloadable && (
                    <button
                      type="button"
                      className={BTN_ICON}
                      title={modalType === "evaluation_submitted" ? "Download PDF" : "Download Excel"}
                      onClick={(e) =>
                        modalType === "evaluation_submitted"
                          ? handleEmployeePdfDownload(e, emp.employee_code)
                          : handleEmployeeExcelDownload(e, emp.employee_code)
                      }
                    >
                      {modalType === "evaluation_submitted" ? <FileText className="size-4" /> : <FileSpreadsheet className="size-4" />}
                    </button>
                  )}
                  {modalType === "not_participating" && (
                    <div className="flex shrink-0 items-center gap-4 text-xs text-gray-700">
                      <label className="flex cursor-pointer items-center gap-1.5">
                        <input
                          type="checkbox"
                          className="size-4 accent-[#972e26]"
                          checked={!!participation[emp.employee_code]?.pms_employee}
                          onChange={() => toggleParticipation(emp.employee_code, "pms_employee")}
                        />
                        PMS Employee
                      </label>
                      <label
                        className={`flex items-center gap-1.5 ${participation[emp.employee_code]?.pms_employee ? "cursor-pointer" : "cursor-not-allowed opacity-50"}`}
                        title={
                          participation[emp.employee_code]?.pms_employee
                            ? "Ticked: Yearly Submission only. Not ticked: Yearly Goals and Q1-Q4, then the Yearly Submission after Q4."
                            : "Tick PMS Employee first"
                        }
                      >
                        <input
                          type="checkbox"
                          className="size-4 accent-[#972e26]"
                          disabled={!participation[emp.employee_code]?.pms_employee}
                          checked={!!participation[emp.employee_code]?.yearly_appraisal_employee}
                          onChange={() => toggleParticipation(emp.employee_code, "yearly_appraisal_employee")}
                        />
                        Yearly Appraisal
                      </label>
                    </div>
                  )}
                  {modalType === "employees" && (
                    <label className="flex shrink-0 cursor-pointer items-center gap-1.5 text-xs text-gray-700">
                      <input
                        type="checkbox"
                        className="size-4 accent-[#972e26]"
                        checked={!!markedNotParticipating[emp.employee_code]}
                        onChange={() => {
                          if (emp.evaluation_started) {
                            toast.error(
                              `${emp.employee_name}'s evaluation has already started, so they can't be marked as Not Participating.`
                            );
                            return;
                          }
                          setMarkedNotParticipating((prev) => ({ ...prev, [emp.employee_code]: !prev[emp.employee_code] }));
                        }}
                      />
                      Not Participating
                    </label>
                  )}
                </li>
              ))}
            </ul>
            {editsParticipation && (
              <div className="flex shrink-0 justify-end">
                <button type="button" className={BTN_PRIMARY} onClick={handleSaveParticipation} disabled={savingParticipation}>
                  {savingParticipation ? "Saving..." : "Save"}
                </button>
              </div>
            )}
          </div>
        )}
      </Modal>

      <BellCurveModal open={showBellCurve} onClose={() => setShowBellCurve(false)} years={years} defaultYear={baseYear} />
      <GoalPreviewDialog employeeCode={preview?.code ?? null} employeeName={preview?.name} year={selectedYear} onClose={() => setPreview(null)} />
    </div>
  );
}

export default AdminView;
