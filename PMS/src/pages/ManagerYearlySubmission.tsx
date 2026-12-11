import { useState, useEffect } from 'react'
import { toast } from 'sonner';
import {
  useYearlySubmission,
  useGoalAssessment,
  useDeleteGoalAttachment,
  useSubmitGoalEvaluation,
  GoalDocumentAttachment,
} from "../hooks/goalevaluation";
import { useFilesUpload } from "@/hooks/file";
import { HiArrowNarrowDown } from 'react-icons/hi';
import { FaRegSave, FaStar } from 'react-icons/fa';
import { TiTickOutline } from 'react-icons/ti';
import {
  IoCloudUploadOutline,
  IoCloseOutline,
  IoTrendingUpOutline,
  IoSchoolOutline,
  IoRibbonOutline,
  IoWarningOutline,
  IoDocumentTextOutline,
  IoChatbubbleEllipsesOutline,
  IoCheckmarkCircle,
  IoSaveOutline,
  IoSearchOutline,
} from 'react-icons/io5';
import Pagination from '@/components/Pagination';
import { StageReviewCard } from '@/components/StageReviewReadOnly';
import GoalPreviewDialog, { PreviewGoalsButton } from '@/components/goalplan/GoalPreviewDialog';

const MAX_REVIEW_FILES = 4;
const MAX_COMMENT_LENGTH = 500;
 
type ReviewFlagKey = "eligibleForIncrement" | "trainingRequirementsIdentified" | "eligibleForPromotion" | "pip";
 
interface ManagerReview {
  rating: number;
  eligibleForIncrement: boolean;
  trainingRequirementsIdentified: boolean;
  eligibleForPromotion: boolean;
  pip: boolean;
  comment: string;
  files: File[];
}
 
const emptyReview: ManagerReview = {
  rating: 0,
  eligibleForIncrement: false,
  trainingRequirementsIdentified: false,
  eligibleForPromotion: false,
  pip: false,
  comment: "",
  files: [],
};
 
// Statuses reached once the reporting manager has already submitted their review
// (the next stage may have been auto-skipped if the same person holds it).
const REPORTING_MANAGER_DONE_STATUSES = [
  "Functional Manager Review",
  "Skip Level Manager Review",
  "HR Review",
  "HR Submitted",
  "Evaluation Submitted",
];

const REVIEW_CHECKBOXES: { key: ReviewFlagKey; label: string; icon: typeof IoTrendingUpOutline }[] = [
  { key: "eligibleForIncrement", label: "Eligible for Increment", icon: IoTrendingUpOutline },
  { key: "trainingRequirementsIdentified", label: "Training Required", icon: IoSchoolOutline },
  { key: "eligibleForPromotion", label: "Eligible for Promotion", icon: IoRibbonOutline },
  { key: "pip", label: "PIP (Performance Improvement Plan)", icon: IoWarningOutline },
];

// Goal Assessment field behind each checkbox.
const FLAG_FIELDS: Record<ReviewFlagKey, string> = {
  eligibleForIncrement: "eligible_for_increment",
  trainingRequirementsIdentified: "training_requirement_identified",
  eligibleForPromotion: "eligible_for_promotion",
  pip: "pip",
};
 
// `goalPlan` and `year` show only the review of that goal plan's employee, without the list
// controls: used in the pop-up the manager gets on approving Q4 (Goal Approvals).
function ManagerYearlySubmission({ goalPlan, year }: { goalPlan?: string; year?: string } = {}) {
 
    const [selectedYear, setSelectedYear] = useState(year ?? "");
    const [searchTerm, setSearchTerm] = useState("");
    // The employee whose goals are open in the preview pop-up.
    const [preview, setPreview] = useState<{ code: string; name: string } | null>(null);
    const [excludeComment, setExcludeComment] = useState(false);
    const [yearlyAppraisalOnly, setYearlyAppraisalOnly] = useState(false);
    const [currentPage, setCurrentPage] = useState(1);
    const [rowsPerPage, setRowsPerPage] = useState(10);
    const [sortField, setSortField] = useState<"id" | "designation" | null>(null);
    const [sortOrder, setSortOrder] = useState<"asc" | "desc">("desc");
    const [reviews, setReviews] = useState<Record<string, ManagerReview>>({});
    const [hoveredRating, setHoveredRating] = useState<Record<string, number>>({});
    const [savingDocname, setSavingDocname] = useState<string | null>(null);
    const [submittingDocname, setSubmittingDocname] = useState<string | null>(null);
    const [existingAttachments, setExistingAttachments] = useState<
      Record<string, GoalDocumentAttachment[]>
    >({});
    const [validationErrors, setValidationErrors] = useState<
      Record<string, { rating?: boolean; comment?: boolean }>
    >({});
    const [isSubmitting, setIsSubmitting] = useState(false);
 
    const getReview = (docname: string) => reviews[docname] || emptyReview;
    const getExistingAttachments = (docname: string) => existingAttachments[docname] || [];
 
    const toggleReviewFlag = (docname: string, key: ReviewFlagKey) => {
      const current = getReview(docname);
      setReviews((prev) => ({
        ...prev,
        [docname]: { ...current, [key]: !current[key] },
      }));
    };
 
    const clearValidationError = (docname: string, key: "rating" | "comment") => {
      setValidationErrors((prev) => {
        if (!prev[docname]?.[key]) return prev;
        const rest = { ...prev[docname] };
        delete rest[key];
        return { ...prev, [docname]: rest };
      });
    };

    const setRating = (docname: string, rating: number) => {
      const current = getReview(docname);
      setReviews((prev) => ({
        ...prev,
        [docname]: { ...current, rating: current.rating === rating ? 0 : rating },
      }));
      clearValidationError(docname, "rating");
    };

    const setComment = (docname: string, comment: string) => {
      setReviews((prev) => ({
        ...prev,
        [docname]: { ...getReview(docname), comment },
      }));
      if (comment.trim()) clearValidationError(docname, "comment");
    };
 
    const addFiles = (docname: string, incoming: FileList | null) => {
      if (!incoming || incoming.length === 0) return;
      const current = getReview(docname);
      const room = MAX_REVIEW_FILES - getExistingAttachments(docname).length - current.files.length;
      if (room <= 0) return;
      const nextFiles = [...current.files, ...Array.from(incoming).slice(0, room)];
      setReviews((prev) => ({
        ...prev,
        [docname]: { ...current, files: nextFiles },
      }));
    };
 
    const removeFile = (docname: string, index: number) => {
      const current = getReview(docname);
      setReviews((prev) => ({
        ...prev,
        [docname]: { ...current, files: current.files.filter((_, i) => i !== index) },
      }));
    };
 
    const { evaluations, loading, baseYear, years, enableYearlyAppraisal, refetch } = useYearlySubmission(
      selectedYear
    );
 
    useEffect(() => {
      if (!evaluations || evaluations.length === 0) return;
 
      setReviews((prev) => {
        const next = { ...prev };
        let changed = false;
        evaluations.forEach((emp: any) => {
          const rowKey = emp.docname || emp.employee_code;
          if (!next[rowKey]) {
            next[rowKey] = {
              rating: emp.rating || 0,
              eligibleForIncrement: !!emp.eligible_for_increment,
              trainingRequirementsIdentified: !!emp.training_requirement_identified,
              eligibleForPromotion: !!emp.eligible_for_promotion,
              pip: !!emp.pip,
              comment: emp.comment || "",
              files: [],
            };
            changed = true;
          }
        });
        return changed ? next : prev;
      });
 
      setExistingAttachments((prev) => {
        const next = { ...prev };
        evaluations.forEach((emp: any) => {
          const rowKey = emp.docname || emp.employee_code;
          next[rowKey] = emp.attachments || [];
        });
        return next;
      });
    }, [evaluations]);
 
    const { createGoalAssessment } = useGoalAssessment();
    const { deleteGoalAttachment } = useDeleteGoalAttachment();
    const { submitGoalEvaluation } = useSubmitGoalEvaluation();
    const filesUpload = useFilesUpload();
 
    const handleRemoveExistingAttachment = async (
      docname: string,
      employeeCode: string,
      fileUrl: string
    ) => {
      const result = await deleteGoalAttachment(employeeCode, selectedYear, fileUrl);
 
      if (result?.error) {
        toast.error(result.error);
        return;
      }
 
      setExistingAttachments((prev) => ({
        ...prev,
        [docname]: (prev[docname] || []).filter((f) => f.file_url !== fileUrl),
      }));
      toast.success("Attachment removed successfully.");
    };
 
    const uploadReviewFiles = (docname: string, employeeCode: string, files: File[]) =>
      new Promise<{ fileUrls: string[]; allSucceeded: boolean }>((resolve) => {
        if (files.length === 0) {
          resolve({ fileUrls: [], allSucceeded: true });
          return;
        }
 
        const fileUrls: string[] = [];
 
        filesUpload.mutate({
          files,
          employeeCode,
          year: selectedYear,
          doctype: "Goal Assessment",
          docname,
          isPrivate: 1,
          onProgress: () => {},
          onFileUploaded: (fileUrl) => fileUrls.push(fileUrl),
          onComplete: (status) => resolve({ fileUrls, allSucceeded: status }),
          onError: () => resolve({ fileUrls, allSucceeded: false }),
        });
      });
 
    const handleSaveReview = async (docname: string, employeeCode: string) => {
      const review = getReview(docname);
 
      setSavingDocname(docname);
      try {
        const { fileUrls, allSucceeded } = await uploadReviewFiles(docname, employeeCode, review.files);
 
        const result = await createGoalAssessment({
          employee_code: employeeCode,
          year: selectedYear,
          goals: [],
          rating: review.rating,
          eligible_for_increment: review.eligibleForIncrement,
          training_requirement_identified: review.trainingRequirementsIdentified,
          eligible_for_promotion: review.eligibleForPromotion,
          pip: review.pip,
          comment: review.comment.trim(),
          attachments: fileUrls,
          goal_name_for_yearly_assesment: "Yearly submission",
        });
 
        if (result?.error) {
          toast.error(result.error);
          return;
        }
 
        if (!allSucceeded) {
          toast.error("Review saved, but some attachments failed to upload.");
        } else {
          toast.success("Review saved successfully!");
        }
 
        setReviews((prev) => ({
          ...prev,
          [docname]: { ...getReview(docname), files: [] },
        }));
        refetch();
      } finally {
        setSavingDocname(null);
      }
    };

    const allSubmitted =
      !!evaluations && evaluations.length > 0 &&
      evaluations.every((emp: any) => REPORTING_MANAGER_DONE_STATUSES.includes(emp.status));

    const hasSubmittedRows =
      !!evaluations && evaluations.some((emp: any) => REPORTING_MANAGER_DONE_STATUSES.includes(emp.status));

    const isCurrentYear = !!baseYear && selectedYear === baseYear;

    // Save the row's current review (incl. new attachments), then submit it.
    const saveAndSubmitReview = async (rowKey: string, employeeCode: string) => {
      const review = getReview(rowKey);
      const { fileUrls, allSucceeded } = await uploadReviewFiles(rowKey, employeeCode, review.files);

      const saveResult = await createGoalAssessment({
        employee_code: employeeCode,
        year: selectedYear,
        goals: [],
        rating: review.rating,
        eligible_for_increment: review.eligibleForIncrement,
        training_requirement_identified: review.trainingRequirementsIdentified,
        eligible_for_promotion: review.eligibleForPromotion,
        pip: review.pip,
        comment: review.comment.trim(),
        attachments: fileUrls,
        goal_name_for_yearly_assesment: "Yearly submission",
      });
      if (saveResult?.error) return { ok: false, error: saveResult.error as string };
      if (!allSucceeded) return { ok: false, error: "Some attachments failed to upload." };

      const submitResult = await submitGoalEvaluation(employeeCode, selectedYear, review.comment.trim());
      if (submitResult?.error) return { ok: false, error: submitResult.error as string };
      return { ok: true };
    };

    const handleSubmitReview = async (rowKey: string, employeeCode: string) => {
      const review = getReview(rowKey);
      const rowErrors: { rating?: boolean; comment?: boolean } = {};
      if (!review.rating || review.rating <= 0) rowErrors.rating = true;
      if (!review.comment || !review.comment.trim()) rowErrors.comment = true;

      if (rowErrors.rating || rowErrors.comment) {
        setValidationErrors((prev) => ({ ...prev, [rowKey]: rowErrors }));
        toast.error("Rating and comments are required before submitting.");
        return;
      }

      setSubmittingDocname(rowKey);
      try {
        const result = await saveAndSubmitReview(rowKey, employeeCode);
        if (!result.ok) {
          toast.error(result.error || "Failed to submit review.");
          return;
        }
        toast.success("Review submitted successfully!");
        setValidationErrors((prev) => {
          const rest = { ...prev };
          delete rest[rowKey];
          return rest;
        });
        setReviews((prev) => ({ ...prev, [rowKey]: { ...getReview(rowKey), files: [] } }));
        refetch();
      } finally {
        setSubmittingDocname(null);
      }
    };

    const handleSubmitAll = async () => {
      if (!enableYearlyAppraisal || allSubmitted || !isCurrentYear) return;
      if (!evaluations || evaluations.length === 0) return;

      // Rows already submitted (e.g. one at a time with the row Submit button) are skipped
      const pending = evaluations.filter(
        (emp: any) => !REPORTING_MANAGER_DONE_STATUSES.includes(emp.status)
      );
      if (pending.length === 0) {
        toast.success("All employee reviews are already submitted.");
        return;
      }

      const errors: Record<string, { rating?: boolean; comment?: boolean }> = {};
      const missingEmployees: string[] = [];

      pending.forEach((emp: any) => {
        const rowKey = emp.docname || emp.employee_code;
        const review = getReview(rowKey);
        const rowErrors: { rating?: boolean; comment?: boolean } = {};

        if (!review.rating || review.rating <= 0) rowErrors.rating = true;
        if (!review.comment || !review.comment.trim()) rowErrors.comment = true;

        if (rowErrors.rating || rowErrors.comment) {
          errors[rowKey] = rowErrors;
          missingEmployees.push(emp.employee_code);
        }
      });

      setValidationErrors(errors);

      if (missingEmployees.length > 0) {
        toast.error(
          `Rating and comment are required before submitting. Missing for: ${missingEmployees.join(", ")}`
        );
        return;
      }

      setIsSubmitting(true);
      try {
        const failed: string[] = [];
        let submitted = 0;

        for (const emp of pending) {
          const rowKey = emp.docname || emp.employee_code;
          const result = await saveAndSubmitReview(rowKey, emp.employee_code);
          if (result.ok) {
            submitted += 1;
          } else {
            failed.push(`${emp.employee_code} (${result.error || "unknown error"})`);
          }
        }

        const skipped = evaluations.length - pending.length;
        const skippedNote = skipped > 0 ? ` ${skipped} already submitted earlier.` : "";

        if (failed.length > 0) {
          toast.error(
            `Submitted ${submitted} of ${pending.length} review(s). Could not submit: ${failed.join("; ")}.${skippedNote}`
          );
        } else {
          toast.success(`Submitted ${submitted} review(s) successfully.${skippedNote}`);
          setValidationErrors({});
        }

        refetch();
      } finally {
        setIsSubmitting(false);
      }
    };
 
    const formatDate = (dateStr?: string) => {
      if (!dateStr) return "";
      return new Date(dateStr)
        .toLocaleDateString("en-GB", {
          day: "2-digit",
          month: "short",
          year: "numeric",
        })
        .toUpperCase();
    };
 
    useEffect(() => {
      if (baseYear && !selectedYear) {
        setSelectedYear(baseYear);
      }
    }, [baseYear]);
 
    const handleSearchChange = (value: string) => {
      setSearchTerm(value);
      setCurrentPage(1);
    };

    const handleSort = (field: "id" | "designation") => {
      if (sortField === field) {
        setSortOrder(sortOrder === "asc" ? "desc" : "asc");
      } else {
        setSortField(field);
        setSortOrder("asc");
      }
      setCurrentPage(1);
    };
 
    const filteredEmployees = evaluations.filter((emp: any) => {
      if (goalPlan) return emp.goal_plan === goalPlan;
      if (yearlyAppraisalOnly && !emp.yearly_appraisal_employee) return false;
      const term = searchTerm.trim().toLowerCase();
      if (!term) return true;
      return (
        (emp.employee_code || "").toLowerCase().includes(term) ||
        (emp.employee_name || "").toLowerCase().includes(term)
      );
    });

    const sortedEmployees = [...filteredEmployees].sort((a, b) => {
      if (!sortField) return 0;
 
      let valA = "";
      let valB = "";
 
      switch (sortField) {
        case "id":
          valA = `${a.employee_code} ${a.employee_name}`;
          valB = `${b.employee_code} ${b.employee_name}`;
          break;
        case "designation":
          valA = a.designation_name || "";
          valB = b.designation_name || "";
          break;
      }
 
      return sortOrder === "asc"
        ? valA.localeCompare(valB)
        : valB.localeCompare(valA);
    });
 
    const totalPages = Math.ceil(sortedEmployees.length / rowsPerPage);
    const indexOfLastRow = currentPage * rowsPerPage;
    const indexOfFirstRow = indexOfLastRow - rowsPerPage;
    const currentRows = sortedEmployees.slice(indexOfFirstRow, indexOfLastRow);
 
    const handlePageChange = (page: number) => {
      if (page >= 1 && page <= totalPages) setCurrentPage(page);
    };
 
  if (goalPlan && !loading && filteredEmployees.length === 0) {
    return (
      <p className="py-6 text-center text-sm text-gray-500">
        The yearly submission for this employee is not ready yet. Open it later from Yearly Submission.
      </p>
    );
  }

  return (
    <div className={goalPlan ? "bg-white" : "bg-white min-h-screen border rounded-lg px-6 py-2"}>
      {!goalPlan && (<>
      {/* Header */}
      <div className="flex items-center pb-2">
        <h1 className="text-primary font-semibold mr-4">Yearly Submission</h1>
      </div>
      <div className="flex items-center justify-between gap-3">
        
        <div className="flex items-center gap-3">
           <select
            value={selectedYear}
            onChange={(e) => setSelectedYear(e.target.value)}
            className="px-2 py-1 border rounded-md text-[0.65rem]"
          >
            {years.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>

          <div className="flex items-center border rounded-md px-2 py-1 gap-1 flex-1 w-70">
            <IoSearchOutline className="text-gray-400 text-xs" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => handleSearchChange(e.target.value)}
              placeholder="Search by employee ID or name..."
              className="w-full text-[0.65rem] focus:outline-none"
            />
          </div>

{/* Yearly appraisal employees have only the Yearly Submission (no goal plan or Q1-Q4). */}
          <label className="flex items-center gap-1.5 text-[0.65rem] text-gray-600 select-none cursor-pointer whitespace-nowrap"
            title="Show only employees on the yearly appraisal, without yearly goals and quarters">
            <input
              type="checkbox"
              checked={yearlyAppraisalOnly}
              onChange={(e) => { setYearlyAppraisalOnly(e.target.checked); setCurrentPage(1); }}
              className="h-3.5 w-3.5 rounded border-gray-300 text-primary accent-primary focus:ring-primary"
            />
            Yearly appraisal only
          </label>

          {hasSubmittedRows && (
            <label className="flex items-center gap-1.5 text-[0.65rem] text-gray-600 select-none cursor-pointer whitespace-nowrap">
              <input
                type="checkbox"
                checked={excludeComment}
                onChange={(e) => setExcludeComment(e.target.checked)}
                className="h-3.5 w-3.5 rounded border-gray-300 text-primary accent-primary focus:ring-primary"
              />
              Exclude Comment
            </label>
          )}
        </div>
        

          {/* {fromDate && toDate && (
            <div className="text-[0.65rem] text-gray-600 flex items-center gap-1">
              <span className="font-medium">Period:</span>
              <span>{formatDate(fromDate)}</span>–
              <span>{formatDate(toDate)}</span>
            </div>
          )} */}
          <button
            type="button"
            onClick={handleSubmitAll}
            disabled={isSubmitting || !enableYearlyAppraisal || allSubmitted || !isCurrentYear}
            // title={
            //   !enableYearlyAppraisal
            //     ? "Yearly Appraisal is disabled in Admin Settings"
            //     : allSubmitted
            //     ? "All employee reviews have already been submitted"
            //     : undefined
            // }
            className="bg-primary py-1 px-2 text-xs rounded-md text-white disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isSubmitting ? "Submitting..." : "Submit All"}
          </button>
 
      </div>
      </>)}
      {goalPlan ? (
        <div className="mt-1 mb-1 rounded-md border border-gray-200 bg-gray-50 px-3 py-2 text-xs text-gray-600">
          Rate the year and save. Your review is kept in Yearly Submission, where you submit it
          {enableYearlyAppraisal ? "." : " once HR enables the yearly appraisal."}
        </div>
      ) : !enableYearlyAppraisal && (
        <div className="mt-1 mb-1 rounded-md border border-st-pending-line bg-st-pending-soft px-3 py-2 text-xs text-st-pending">
          Yearly appraisal is not enabled yet. You can fill in and save reviews as drafts; Submit opens once HR enables it.
        </div>
      )}
       <div className="border rounded-lg w-full mt-1">
         {/* Table */}
        <table className="w-full table-fixed text-left">
          <colgroup>
            <col className="w-[25%]" />
            <col className="w-[20%]" />
            <col className="w-[25%]" />
            <col className="w-[27%]" />
            <col className="w-[3%]" />
          </colgroup>
          <thead className="bg-gray-100 text-gray-700 text-xs ">
            <tr>
              <th className="py-3 px-4 cursor-pointer" onClick={() => handleSort("id")}>
                <div className="flex items-center gap-2">
                  Employee ID / Name
                  <HiArrowNarrowDown
                    className={`text-gray-400 text-xs  transition-transform ${
                      sortField === "id" && sortOrder === "asc" ? "rotate-180" : ""
                    }`}
                  />
                </div>
              </th>
              {/* Designation */}
              <th className="py-3 px-4 cursor-pointer" onClick={() => handleSort("designation")}>
                <div className="flex items-center gap-2">
                  Designation
                  <HiArrowNarrowDown
                    className={`text-gray-400 text-xs transition-transform ${
                      sortField === "designation" && sortOrder === "asc" ? "rotate-180" : ""
                    }`}
                  />
                </div>
              </th>
              {/* Manager Review */}
              <th className="py-3 px-4">Manager Review</th>
              <th className="py-3 px-4">{!allSubmitted && "Comments"}</th>
              <th className="py-3"></th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={3} className="text-center py-4 text-gray-500">
                  Loading data...
                </td>
              </tr>
            ) : currentRows.length === 0 ? (
              <tr>
                <td colSpan={3} className="py-8 text-center text-sm text-gray-500">No employees to review for this year.</td>
              </tr>
            ) : (
              currentRows.map((emp) => {
                const rowKey = emp.docname || emp.employee_code;
                const review = getReview(rowKey);
                const existingFiles = getExistingAttachments(rowKey);
                const fileLimitReached =
                  existingFiles.length + review.files.length >= MAX_REVIEW_FILES;
                const rowErrors = validationErrors[rowKey];
                const isSubmitted = REPORTING_MANAGER_DONE_STATUSES.includes(emp.status);
                // Editing and saving (draft) are open any time; submitting waits for Enable Yearly Appraisal.
                const isRowLocked = isSubmitted || !isCurrentYear;
                const submitLocked = isRowLocked || !enableYearlyAppraisal;
                // Functional/skip-level review stages are auto-skipped when that manager is
                // the same person as the reporting manager, so no rating/comment is ever
                // recorded for the stage — only show it once it actually has data.
                const hasFunctionalReview =
                  !!(emp.functional_manager_comment && emp.functional_manager_comment.trim()) ||
                  (emp.functional_manager_rating || 0) > 0;
                const hasSkipLevelReview =
                  !!(emp.skip_level_manager_comment && emp.skip_level_manager_comment.trim()) ||
                  (emp.skip_level_manager_rating || 0) > 0; 
                const hasHRReview =
                  emp.status === "Evaluation Submitted" &&
                  (
                    !!(emp.hr_comment && emp.hr_comment.trim()) ||
                    (emp.hr_rating || 0) > 0
                  );                                  

                return (
                  <tr key={rowKey} className="border-b text-xs align-top transition">
                    <td className="px-4 py-3 break-words" title={`${emp.employee_code} / ${emp.employee_name}`}>
                      {emp.employee_code} / {emp.employee_name}
                      {emp.goal_plan && (
                        <div><PreviewGoalsButton onClick={() => setPreview({ code: emp.employee_code, name: emp.employee_name })} /></div>
                      )}
                    </td>
                    <td className="px-4 py-3 break-words" title={emp.designation_name || "-"}>
                      {emp.designation_name || "-"}
                    </td>
                    <td className="px-4 py-3" colSpan={isSubmitted ? 2 : 1}>
                      {isSubmitted ? (
                        /* ── View mode: one row per review stage, checklist/attachments last ── */
                        <StageReviewCard
                          truncateComment={excludeComment}
                          manager={{
                            rating: emp.rating,
                            checklist: REVIEW_CHECKBOXES.map(({ key, label }) => ({
                              key,
                              label,
                              value: !!(emp as any)[FLAG_FIELDS[key]],
                            })),
                            comment: emp.comment,
                            attachments: existingFiles,
                            submittedByName: emp.manager_name,
                            submittedOn: emp.submitted_on,
                          }}
                          functional={
                            hasFunctionalReview
                              ? {
                                  rating: emp.functional_manager_rating,
                                  comment: emp.functional_manager_comment,
                                  submittedByName: emp.functional_manager_name,
                                  submittedOn: emp.functional_manager_submitted_on,
                                }
                              : undefined
                          }
                          skipLevel={
                            hasSkipLevelReview
                              ? {
                                  rating: emp.skip_level_manager_rating,
                                  comment: emp.skip_level_manager_comment,
                                  submittedByName: emp.skip_level_manager_name,
                                  submittedOn: emp.skip_level_manager_submitted_on,
                                }
                              : undefined
                          }
                          hr={
                            hasHRReview
                              ? {
                                  rating: emp.hr_rating || 0,
                                  comment: emp.hr_comment || "",
                                  submittedByName: emp.hr_submitted_by || "HR",
                                  submittedOn: emp.hr_submitted_on,
                                }
                              : undefined
                          }                          
                        />
                      ) : (
                        <div className="flex w-full flex-col divide-y divide-gray-100 rounded-xl border border-gray-200 bg-white shadow-sm transition-shadow hover:shadow-md">
                            {/* Rating */}
                            <div
                              className={`flex flex-col gap-1 px-3 py-2.5 ${
                                rowErrors?.rating ? "bg-red-50" : ""
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-[0.6rem] font-semibold uppercase tracking-wide text-gray-400">
                                  Rating
                                </span>
                                <div className="flex items-center gap-0.5">
                                  {[1, 2, 3, 4, 5].map((star) => (
                                    <button
                                      key={star}
                                      type="button"
                                      onClick={() => setRating(rowKey, star)}
                                      disabled={isRowLocked}
                                      className="p-0.5 transition-transform hover:scale-110 disabled:cursor-not-allowed disabled:hover:scale-100"
                                      aria-label={`Rate ${star} star${star > 1 ? "s" : ""}`}
                                    >
                                      <FaStar
                                        className={`h-3.5 w-3.5 transition-colors ${
                                          star <= review.rating ? "text-amber-400" : "text-gray-200"
                                        }`}
                                      />
                                    </button>
                                  ))}
                                  <span className=" p-1 min-w-[1.5rem] text-[0.65rem] bg-primary/30  font-medium text-primary rounded-full">
                                    {review.rating > 0 ? `${review.rating}/5` : "0/5"}
                                  </span>
                                </div>
                              </div>
                              {rowErrors?.rating && (
                                <span className="text-[0.6rem] font-medium text-red-500">
                                  Rating is required
                                </span>
                              )}
                            </div>

                            {/* Review checkboxes */}
                            <div className="flex flex-col gap-2 px-3 py-2.5">
                              <span className="text-[0.6rem] font-semibold uppercase tracking-wide text-gray-400">
                                Recommendations
                              </span>
                              {REVIEW_CHECKBOXES.map(({ key, label }) => (
                                <label
                                  key={key}
                                  className={`flex items-center gap-2 text-[0.68rem] text-gray-700 select-none ${
                                    isRowLocked ? "cursor-not-allowed opacity-60" : "cursor-pointer"
                                  }`}
                                >
                                  <input
                                    type="checkbox"
                                    checked={review[key]}
                                    onChange={() => toggleReviewFlag(rowKey, key)}
                                    disabled={isRowLocked}
                                    className="h-3.5 w-3.5 rounded border-gray-300 text-primary accent-primary focus:ring-primary"
                                  />
                                  {label}
                                </label>
                              ))}
                            </div>

                            {/* File upload */}
                            <div className="flex flex-col gap-2 px-3 py-2.5">
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-[0.6rem] font-semibold uppercase tracking-wide text-gray-400">
                                  Attachments
                                </span>
                                <span className="text-[0.6rem] font-medium text-gray-400">
                                  {existingFiles.length + review.files.length}/{MAX_REVIEW_FILES}
                                </span>
                              </div>

                              {existingFiles.length > 0 && (
                                <ul className="flex flex-col gap-1">
                                  {existingFiles.map((file) => (
                                    <li
                                      key={file.file_url}
                                      className="flex items-center justify-between gap-2 rounded-md bg-gray-50 px-2 py-1 text-[0.6rem]"
                                    >
                                      <a
                                        href={file.file_url}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="truncate text-primary hover:underline"
                                      >
                                        {file.file_name}
                                      </a>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          handleRemoveExistingAttachment(rowKey, emp.employee_code, file.file_url)
                                        }
                                        disabled={isRowLocked}
                                        className="text-gray-400 hover:text-red-500 disabled:cursor-not-allowed disabled:opacity-50"
                                        aria-label="Remove file"
                                      >
                                        <IoCloseOutline />
                                      </button>
                                    </li>
                                  ))}
                                </ul>
                              )}

                              <label
                                className={`flex items-center justify-center gap-1.5 rounded-lg border border-dashed px-2 py-1.5 text-[0.65rem] font-medium transition ${
                                  fileLimitReached || isRowLocked
                                    ? "cursor-not-allowed border-gray-200 text-gray-300"
                                    : "cursor-pointer border-gray-300 text-gray-500 hover:border-primary hover:bg-secondary/60 hover:text-primary"
                                }`}
                              >
                                <input
                                  type="file"
                                  multiple
                                  hidden
                                  disabled={fileLimitReached || isRowLocked}
                                  onChange={(e) => {
                                    addFiles(rowKey, e.target.files);
                                    e.target.value = "";
                                  }}
                                />
                                <IoCloudUploadOutline className="text-sm" />
                                {fileLimitReached ? "Limit reached" : "Attach file"}
                              </label>

                              {review.files.length > 0 && (
                                <ul className="flex flex-col gap-1">
                                  {review.files.map((file, idx) => (
                                    <li
                                      key={`${file.name}-${idx}`}
                                      className="flex items-center justify-between gap-2 rounded-md bg-gray-50 px-2 py-1 text-[0.6rem]"
                                    >
                                      <span className="truncate">{file.name}</span>
                                      <button
                                        type="button"
                                        onClick={() => removeFile(rowKey, idx)}
                                        disabled={isRowLocked}
                                        className="text-gray-400 hover:text-red-500 disabled:cursor-not-allowed disabled:opacity-50"
                                        aria-label="Remove file"
                                      >
                                        <IoCloseOutline />
                                      </button>
                                    </li>
                                  ))}
                                </ul>
                              )}
                            </div>
                        </div>
                      )}
                    </td>
                    {!isSubmitted && (
                      <td className="px-4 py-3">
                        <div
                          className={`flex w-full flex-col gap-1.5 rounded-xl border p-3 shadow-sm transition-shadow focus-within:shadow-md hover:shadow-md ${
                            rowErrors?.comment
                              ? "border-red-300 bg-red-50 focus-within:border-red-400"
                              : "border-gray-200 bg-white focus-within:border-primary/50"
                          }`}
                        >
                          <div className="flex items-center justify-between">
                            <span className="text-[0.6rem] font-semibold uppercase tracking-wide text-gray-400">
                              Comments
                            </span>
                            <span className="text-[0.6rem] font-medium text-gray-300">
                              {review.comment.length}/{MAX_COMMENT_LENGTH}
                            </span>
                          </div>
                          <textarea
                            value={review.comment}
                            maxLength={MAX_COMMENT_LENGTH}
                            onChange={(e) => setComment(rowKey, e.target.value.slice(0, MAX_COMMENT_LENGTH))}
                            placeholder="Add comments or feedback"
                            rows={10}
                            disabled={isRowLocked}
                            className="w-full resize-none rounded-md border-0 bg-transparent p-0 text-[0.68rem] leading-relaxed text-gray-700 placeholder:text-gray-300 focus:outline-none focus:ring-0 disabled:cursor-not-allowed disabled:opacity-60"
                          />
                          {rowErrors?.comment && (
                            <span className="text-[0.6rem] font-medium text-red-500">
                              Comment is required
                            </span>
                          )}
                        </div>
                      </td>
                    )}
                    <td className="flex gap-1 justify-center items-center py-3 text-center">
                      <button
                        type="button"
                        onClick={() => handleSaveReview(rowKey, emp.employee_code)}
                        disabled={savingDocname === rowKey || submittingDocname === rowKey || isSubmitting || isRowLocked}
                        className="inline-flex items-center justify-center rounded-md p-1.5 text-gray-500 transition hover:bg-secondary/60 hover:text-primary disabled:cursor-not-allowed disabled:opacity-50"
                        aria-label="Save review"
                        // title={
                        //   isSubmitted
                        //     ? "Already submitted"
                        //     : !enableYearlyAppraisal
                        //     ? "Yearly Appraisal is disabled in Admin Settings"
                        //     : "Save review"
                        // }
                      >
                          <FaRegSave className="h-4 w-4" />
                      </button>
                      {/* The Q4 pop-up only saves; submitting is done in Yearly Submission. */}
                      {!goalPlan && (
                        <button
                          type="button"
                          onClick={() => handleSubmitReview(rowKey, emp.employee_code)}
                          disabled={savingDocname === rowKey || submittingDocname === rowKey || isSubmitting || submitLocked}
                          className="inline-flex items-center justify-center rounded-md p-1.5 text-gray-500 transition hover:bg-secondary/60 hover:text-primary disabled:cursor-not-allowed disabled:opacity-50"
                          aria-label="Submit review"
                          title={!enableYearlyAppraisal && !isRowLocked ? "Submit opens once HR enables the yearly appraisal" : "Submit review"}
                        >
                          <TiTickOutline className="h-5 w-5" />
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
 
        {/* Pagination */}
        {!goalPlan && <Pagination
          rowsPerPage={rowsPerPage}
          setRowsPerPage={setRowsPerPage}
          currentPage={currentPage}
          setCurrentPage={setCurrentPage}
          totalPages={totalPages}
          handlePageChange={handlePageChange}
        />}
       </div>
      <GoalPreviewDialog employeeCode={preview?.code ?? null} employeeName={preview?.name} year={selectedYear} onClose={() => setPreview(null)} />
    </div>
  )
}
 
export default ManagerYearlySubmission