import { useRef, useState } from "react";
import { toast } from "sonner";
import { Paperclip, X } from "lucide-react";
import frappe from "@/utils/frappe-client";
import { FieldLabel } from "./fields";

const ALLOWED = ["pdf", "docx", "xlsx", "jpg", "jpeg", "png", "csv"];
const MAX_BYTES = 2 * 1024 * 1024; // same limit as the existing PMS uploads

// One supporting document per goal per quarter. It is uploaded to the saved quarter as a
// private file, so only people who can open the quarter can open the file.
export default function GoalAttachment({ id, url, reviewName, editable, onChange }: {
  id: string; url?: string | null; reviewName?: string | null; editable: boolean; onChange: (url: string) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);

  const upload = async (file?: File) => {
    if (!file || !reviewName) return;
    const extension = file.name.split(".").pop()?.toLowerCase() ?? "";
    if (!ALLOWED.includes(extension)) return toast.error(`Use one of: ${ALLOWED.join(", ")}.`);
    if (file.size > MAX_BYTES) return toast.error("The file must be 2 MB or smaller.");
    setBusy(true);
    try {
      const res = await frappe.file.uploadFile(file, { isPrivate: true, doctype: "JH Goal Quarterly Review", docname: reviewName });
      const fileUrl = res?.data?.message?.file_url;
      if (fileUrl) {
        onChange(fileUrl);
        toast.success("Attached. Save the draft to keep it.");
      }
    } catch {
      toast.error("The file could not be uploaded.");
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  };

  return (
    <div className="min-w-0 flex-[1_1_200px]">
      <FieldLabel htmlFor={id}>Supporting document</FieldLabel>
      <div className="mt-1 flex min-h-8 items-center gap-2 text-sm">
        {url ? (
          <>
            <a href={url} target="_blank" rel="noreferrer" className="inline-flex min-w-0 items-center gap-1 text-[#972e26] hover:underline">
              <Paperclip className="size-4 shrink-0" /><span className="truncate">{url.split("/").pop()}</span>
            </a>
            {editable && (
              <button type="button" aria-label="Remove document" className="rounded p-0.5 text-gray-400 hover:bg-gray-100 hover:text-gray-700"
                onClick={() => onChange("")}>
                <X className="size-4" />
              </button>
            )}
          </>
        ) : editable && reviewName ? (
          <>
            <input id={id} ref={input} type="file" accept={ALLOWED.map((e) => `.${e}`).join(",")} className="hidden"
              onChange={(e) => upload(e.target.files?.[0])} />
            <button type="button" disabled={busy} onClick={() => input.current?.click()}
              className="inline-flex items-center gap-1 font-medium text-[#972e26] hover:underline disabled:opacity-50">
              <Paperclip className="size-4" /> {busy ? "Uploading..." : "Attach document"}
            </button>
          </>
        ) : (
          <span className="text-xs text-gray-500">{editable ? "Save the draft first, then attach." : "-"}</span>
        )}
      </div>
    </div>
  );
}
