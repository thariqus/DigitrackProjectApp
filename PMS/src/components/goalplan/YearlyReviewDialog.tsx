import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { toast } from "sonner";
import { Paperclip, Star, X } from "lucide-react";
import {
  useDeleteGoalAttachment, useGoalAssessment, useSubmitGoalEvaluation, useYearlySubmission, type GoalDocumentAttachment,
} from "@/hooks/goalevaluation";
import { ACCEPT_FILES, ALLOWED_FILE_TYPES, MAX_FILE_MB, fileProblem, useFilesUpload } from "@/hooks/file";
import GoalsDialog from "./GoalsDialog";
import Notice from "./Notice";
import { BTN_OUTLINE, BTN_PRIMARY } from "./fields";

const MAX_COMMENT = 500;
const MAX_FILES = 4;
// Statuses after the reporting manager has submitted: the review can no longer change here.
const SUBMITTED = ["Functional Manager Review", "Skip Level Manager Review", "HR Review", "HR Submitted", "Evaluation Submitted"];

const FLAGS = [
  { key: "eligible_for_increment", label: "Eligible for increment" },
  { key: "training_requirement_identified", label: "Training required" },
  { key: "eligible_for_promotion", label: "Eligible for promotion" },
  { key: "pip", label: "PIP (Performance Improvement Plan)" },
] as const;
type FlagKey = (typeof FLAGS)[number]["key"];

interface Props {
  open: boolean;
  onClose: () => void;
  goalPlan: string;
  year: string;
  employeeName: string;
}

// After Q4 is approved: the manager's yearly review as a short form. It saves the same record
// Yearly Submission shows; submitting is done there, once HR enables the yearly appraisal.
export default function YearlyReviewDialog({ open, onClose, goalPlan, year, employeeName }: Props) {
  const { evaluations, loading, fetching, refetch, enableYearlyAppraisal } = useYearlySubmission(year);
  const evaluation = evaluations.find((e: { goal_plan?: string }) => e.goal_plan === goalPlan);
  const { createGoalAssessment } = useGoalAssessment();
  const { submitGoalEvaluation } = useSubmitGoalEvaluation();
  const { deleteGoalAttachment } = useDeleteGoalAttachment();
  const filesUpload = useFilesUpload();
  const fileInput = useRef<HTMLInputElement>(null);

  const [rating, setRating] = useState(0);
  const [flags, setFlags] = useState<Record<FlagKey, boolean>>({
    eligible_for_increment: false, training_requirement_identified: false, eligible_for_promotion: false, pip: false,
  });
  const [comment, setComment] = useState("");
  const [files, setFiles] = useState<File[]>([]); // chosen, uploaded on Save or Submit
  const [saved, setSaved] = useState<GoalDocumentAttachment[]>([]);
  const [busy, setBusy] = useState<"save" | "submit" | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);

  // Each time it opens, load the yearly evaluations again: it may have been created moments ago
  // (approving Q4 creates it), and an older list would say "Not ready yet".
  useEffect(() => {
    if (open) refetch();
  }, [open, refetch]);

  // Start from what is saved.
  useEffect(() => {
    if (!evaluation) return;
    setRating(Number(evaluation.rating) || 0);
    setFlags({
      eligible_for_increment: !!evaluation.eligible_for_increment,
      training_requirement_identified: !!evaluation.training_requirement_identified,
      eligible_for_promotion: !!evaluation.eligible_for_promotion,
      pip: !!evaluation.pip,
    });
    setComment(evaluation.comment || "");
    setFiles([]);
  }, [evaluation?.docname, open]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => setSaved(evaluation?.attachments ?? []), [evaluation]);

  const submitted = !!evaluation && SUBMITTED.includes(evaluation.status);
  const canSubmit = enableYearlyAppraisal && !submitted;
  const roomForFiles = MAX_FILES - saved.length - files.length;

  const upload = () =>
    new Promise<{ urls: string[]; ok: boolean }>((resolve) => {
      if (!files.length || !evaluation) return resolve({ urls: [], ok: true });
      const urls: string[] = [];
      filesUpload.mutate({
        files, employeeCode: evaluation.employee_code, year, doctype: "Goal Assessment", docname: evaluation.docname, isPrivate: 1,
        onProgress: () => {}, onFileUploaded: (url: string) => urls.push(url),
        onComplete: (ok: boolean) => resolve({ urls, ok }), onError: () => resolve({ urls, ok: false }),
      });
    });

  // Saves the review (and uploads the chosen files); true when it worked.
  const saveReview = async () => {
    if (!evaluation) return false;
    const { urls, ok } = await upload();
    const result = await createGoalAssessment({
      employee_code: evaluation.employee_code, year, goals: [], rating, ...flags, comment: comment.trim(),
      attachments: urls, goal_name_for_yearly_assesment: "Yearly submission",
    });
    if (result?.error) {
      toast.error(result.error);
      return false;
    }
    setFiles([]);
    if (!ok) toast.error("Review saved, but some attachments failed to upload.");
    return true;
  };

  const save = async () => {
    setBusy("save");
    try {
      if (await saveReview()) toast.success("Review saved.");
      refetch();
    } finally {
      setBusy(null);
    }
  };

  // Submit asks first; rating and comments are required.
  const askSubmit = () => {
    if (!rating || !comment.trim()) {
      toast.error("Rating and comments are required before submitting.");
      return;
    }
    setConfirmOpen(true);
  };

  const submit = async () => {
    if (!evaluation) return;
    setConfirmOpen(false);
    setBusy("submit");
    try {
      if (!(await saveReview())) return;
      const result = await submitGoalEvaluation(evaluation.employee_code, year, comment.trim());
      if (result?.error) {
        toast.error(result.error);
        return;
      }
      toast.success("Yearly review submitted.");
      refetch();
      onClose();
    } finally {
      setBusy(null);
    }
  };

  const removeSaved = async (url: string) => {
    if (!evaluation) return;
    const result = await deleteGoalAttachment(evaluation.employee_code, year, url);
    if (result?.error) {
      toast.error(result.error);
      return;
    }
    setSaved((list) => list.filter((f) => f.file_url !== url));
  };

  return (
    <>
    <GoalsDialog open={open} onClose={onClose} size="md"
      title={`Yearly review · ${employeeName} ${year}`}
      subtitle={evaluation ? <>Goal plan score: <span className="font-semibold text-gray-800">{Number(evaluation.goal_plan_score ?? evaluation.total_score ?? 0)}</span> / 100</> : undefined}
      actions={evaluation && !submitted && (
        <>
          <button type="button" className={canSubmit ? BTN_OUTLINE : BTN_PRIMARY} disabled={busy !== null} onClick={save}>
            {busy === "save" ? "Saving..." : "Save"}
          </button>
          {canSubmit && (
            <button type="button" className={BTN_PRIMARY} disabled={busy !== null} onClick={askSubmit}>
              {busy === "submit" ? "Submitting..." : "Submit"}
            </button>
          )}
        </>
      )}>
      {loading || (fetching && !evaluation) ? (
        <p className="py-6 text-center text-sm text-gray-500">Loading...</p>
      ) : !evaluation ? (
        <Notice tone="info" title="Not ready yet" message="The yearly evaluation is created when Q4 is approved. Open it later from Yearly Submission." />
      ) : (
        <div className="flex flex-col gap-4">
          {submitted && (
            <Notice tone="approved" title="Already submitted" message="This review was submitted and can't be changed here." />
          )}

          <section className="rounded-lg border p-4">
            <h3 className="text-sm font-semibold text-gray-800">Manager review</h3>
            <div className="mt-3 flex items-center gap-3">
              <span className="w-16 text-xs font-medium text-gray-600">Rating</span>
              <div className="flex items-center gap-1" role="radiogroup" aria-label="Rating">
                {[1, 2, 3, 4, 5].map((star) => (
                  <button key={star} type="button" role="radio" aria-checked={rating === star} aria-label={`${star} of 5`}
                    disabled={submitted} onClick={() => setRating(rating === star ? 0 : star)}
                    className="rounded p-0.5 disabled:cursor-not-allowed">
                    <Star className={`size-6 ${star <= rating ? "fill-[#972e26] text-[#972e26]" : "text-gray-300"}`} />
                  </button>
                ))}
              </div>
              <span className="text-xs text-gray-500">{rating ? `${rating} / 5` : "Not rated"}</span>
            </div>
            <div className="mt-4 grid gap-2 sm:grid-cols-2">
              {FLAGS.map(({ key, label }) => (
                <label key={key}
                  className={`flex items-center gap-2 rounded-md border px-3 py-2 text-sm ${flags[key] ? "border-[#972e26]/40 bg-rose-50 text-gray-800" : "text-gray-700"} ${submitted ? "cursor-not-allowed opacity-70" : "cursor-pointer"}`}>
                  <input type="checkbox" className="accent-[#972e26]" checked={flags[key]} disabled={submitted}
                    onChange={(e) => setFlags({ ...flags, [key]: e.target.checked })} />
                  {label}
                </label>
              ))}
            </div>
          </section>

          <section className="rounded-lg border p-4">
            <label htmlFor="yearly-review-comment" className="text-sm font-semibold text-gray-800">Comments</label>
            <textarea id="yearly-review-comment" value={comment} maxLength={MAX_COMMENT} disabled={submitted}
              onChange={(e) => setComment(e.target.value)} placeholder="Your comments on the year"
              className="mt-2 h-32 w-full resize-none overflow-y-auto rounded-md border border-gray-300 p-2 text-sm focus:border-[#972e26] focus:outline-none disabled:bg-gray-50" />
            <p className="mt-1 text-right text-[11px] text-gray-400">{comment.length} / {MAX_COMMENT}</p>
          </section>

          <section className="rounded-lg border p-4">
            <div className="flex items-center justify-between gap-3">
              <h3 className="text-sm font-semibold text-gray-800">Attachments</h3>
              {!submitted && (
                <button type="button" className={`${BTN_OUTLINE} h-8 px-3`} disabled={roomForFiles <= 0}
                  onClick={() => fileInput.current?.click()}>
                  <Paperclip className="size-4" /> Add files
                </button>
              )}
              {/* Only the types and size the upload accepts, so a file is never taken here and refused later. */}
              <input ref={fileInput} type="file" multiple hidden accept={ACCEPT_FILES}
                onChange={(e) => {
                  const picked = Array.from(e.target.files ?? []);
                  const problems = picked.map(fileProblem).filter(Boolean);
                  if (problems.length) toast.error(`Not attached. ${problems.join("; ")}.`);
                  const chosen = picked.filter((f) => !fileProblem(f)).slice(0, Math.max(roomForFiles, 0));
                  setFiles((list) => [...list, ...chosen]);
                  e.target.value = "";
                }} />
            </div>
            {saved.length + files.length === 0 ? (
              <p className="mt-2 text-xs text-gray-500">No attachments. Up to {MAX_FILES} files: {ALLOWED_FILE_TYPES.join(", ")}, {MAX_FILE_MB} MB each.</p>
            ) : (
              <ul className="mt-2 flex flex-col gap-1.5 text-sm">
                {saved.map((f) => (
                  <li key={f.file_url} className="flex items-center justify-between gap-2 rounded-md bg-gray-50 px-3 py-1.5">
                    <a href={f.file_url} target="_blank" rel="noreferrer" className="truncate text-[#972e26] hover:underline">{f.file_name}</a>
                    {!submitted && (
                      <button type="button" aria-label={`Remove ${f.file_name}`} className="text-gray-400 hover:text-st-rejected"
                        onClick={() => removeSaved(f.file_url)}>
                        <X className="size-4" />
                      </button>
                    )}
                  </li>
                ))}
                {files.map((f, i) => (
                  <li key={`${f.name}-${i}`} className="flex items-center justify-between gap-2 rounded-md border border-dashed px-3 py-1.5">
                    <span className="truncate text-gray-700">{f.name} <span className="text-[11px] text-gray-400">(saved on Save)</span></span>
                    <button type="button" aria-label={`Remove ${f.name}`} className="text-gray-400 hover:text-st-rejected"
                      onClick={() => setFiles((list) => list.filter((_, j) => j !== i))}>
                      <X className="size-4" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {!submitted && (
            <p className="text-xs text-gray-500">
              {canSubmit
                ? "Save keeps this as a draft. Submit sends it on for review; it can't be changed after that."
                : "Save keeps this as a draft in Yearly Submission. Submit opens once HR enables the yearly appraisal."}
            </p>
          )}
        </div>
      )}
    </GoalsDialog>

    {confirmOpen && createPortal(
      <div className="fixed inset-0 z-[100000] flex items-center justify-center p-4">
        <div className="absolute inset-0 bg-gray-900/40" onClick={() => setConfirmOpen(false)} />
        <div role="alertdialog" aria-modal="true" aria-labelledby="submit-review-title"
          className="relative w-full max-w-sm rounded-lg bg-white p-5 shadow-xl">
          <h2 id="submit-review-title" className="text-base font-semibold text-gray-800">Submit yearly review {year}?</h2>
          <p className="mt-2 text-sm text-gray-600">
            Are you sure you want to submit the review of {employeeName} for the {year} yearly appraisal?
          </p>
          <div className="mt-5 flex justify-end gap-2">
            <button type="button" className={BTN_OUTLINE} onClick={() => setConfirmOpen(false)}>No</button>
            <button type="button" className={BTN_PRIMARY} onClick={submit}>Yes</button>
          </div>
        </div>
      </div>,
      document.body
    )}
    </>
  );
}
