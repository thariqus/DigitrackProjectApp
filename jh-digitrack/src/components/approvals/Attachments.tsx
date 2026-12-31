import { useRef } from "react";
import { Download, FileCheck2, FileText, Loader2, Paperclip, X } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  ATTACHMENT_EXTENSIONS,
  ATTACHMENT_MAX_MB,
  attachmentProblem,
  downloadAttachment,
  downloadSignedCopy,
  useRemoveAttachment,
  useUploadAttachments,
} from "@/hooks/adhoc";
import type { AdhocAttachment } from "@/types/adhoc";
import { errorMessage } from "@/utils/server-message";

import { formatDateTime } from "./shared";

const ACCEPT = ATTACHMENT_EXTENSIONS.map((e) => `.${e}`).join(",");
const HINT = `PDF, Word, Excel, CSV, PowerPoint, PNG or JPEG · up to ${ATTACHMENT_MAX_MB}MB each`;

function formatSize(bytes: number) {
  return bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/** Hidden file input behind a button; keeps only files that pass the type and size checks. */
function AttachButton({ onFiles, disabled, label = "Attach files" }: { onFiles: (files: File[]) => void; disabled?: boolean; label?: string }) {
  const input = useRef<HTMLInputElement>(null);
  const pick = (list: FileList | null) => {
    const files = Array.from(list ?? []);
    const problems = files.map(attachmentProblem).filter(Boolean) as string[];
    problems.forEach((p) => toast.error(p));
    const good = files.filter((f) => !attachmentProblem(f));
    if (good.length) onFiles(good);
    if (input.current) input.current.value = "";
  };
  return (
    <>
      <input ref={input} type="file" multiple accept={ACCEPT} className="hidden" onChange={(e) => pick(e.target.files)} />
      <Button type="button" variant="outline" size="sm" disabled={disabled} onClick={() => input.current?.click()}>
        <Paperclip className="h-4 w-4" /> {label}
      </Button>
    </>
  );
}

interface AttachmentChooserProps {
  files: File[];
  onChange: (files: File[]) => void;
  /** Files already on a request being resubmitted, and how to leave one out. */
  attached?: AdhocAttachment[];
  onRemoveAttached?: (file: AdhocAttachment) => void;
}

/** Files chosen in the request form; they upload once the request is saved. */
export function AttachmentChooser({ files, onChange, attached = [], onRemoveAttached }: AttachmentChooserProps) {
  const add = (more: File[]) => onChange([...files, ...more.filter((m) => !files.some((f) => f.name === m.name && f.size === m.size))]);
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex flex-wrap items-center gap-2">
        <AttachButton onFiles={add} />
        <span className="text-xs text-muted-foreground">{HINT}</span>
      </div>
      {files.length + attached.length > 0 && (
        <ul className="flex flex-wrap gap-2">
          {attached.map((file) => (
            <li key={file.name} className="flex max-w-full items-center gap-1 rounded-md border bg-slate-50 px-2 py-1 text-xs">
              <FileText className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
              <span className="truncate">{file.file_name}</span>
              <span className="shrink-0 text-muted-foreground">attached</span>
              <button type="button" aria-label={`Remove ${file.file_name}`} onClick={() => onRemoveAttached?.(file)}>
                <X className="h-3.5 w-3.5" />
              </button>
            </li>
          ))}
          {files.map((file) => (
            <li key={`${file.name}-${file.size}`} className="flex max-w-full items-center gap-1 rounded-md border bg-slate-50 px-2 py-1 text-xs">
              <FileText className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
              <span className="truncate">{file.name}</span>
              <span className="text-muted-foreground">{formatSize(file.size)}</span>
              <button type="button" aria-label={`Remove ${file.name}`} onClick={() => onChange(files.filter((f) => f !== file))}>
                <X className="h-3.5 w-3.5" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

interface AttachmentListProps {
  name: string;
  attachments: AdhocAttachment[];
  canAttach: boolean;
  /** The file shown in the preview. */
  selected?: string;
  onSelect: (file: AdhocAttachment) => void;
}

/** Files on a saved request: preview and download for everyone on it, add and remove while it is open. */
export function AttachmentList({ name, attachments, canAttach, selected, onSelect }: AttachmentListProps) {
  const upload = useUploadAttachments();
  const remove = useRemoveAttachment();

  const addFiles = (files: File[]) =>
    upload.mutate({ name, files }, {
      onSuccess: (failed) => {
        failed.forEach((f) => toast.error(f));
        if (failed.length < files.length) toast.success("Attached.");
      },
    });

  if (!attachments.length && !canAttach) return null;
  return (
    <section className="space-y-2">
      <div className="flex items-center gap-2">
        <h3 className="text-sm font-semibold">Attachments ({attachments.length})</h3>
        {upload.isPending && <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" />}
        {canAttach && <div className="ml-auto"><AttachButton label="Attach" onFiles={addFiles} disabled={upload.isPending} /></div>}
      </div>
      {attachments.length === 0 ? (
        <p className="text-xs text-muted-foreground">{HINT}</p>
      ) : (
        <ul className="divide-y rounded-md border">
          {attachments.map((file) => (
            <li key={file.name} className={cn("flex items-center gap-1 px-2 py-1.5 text-xs", selected === file.name && "bg-[#972e26]/5")}>
              <FileText className="mr-1 h-4 w-4 shrink-0 text-muted-foreground" />
              <button type="button" className="min-w-0 flex-1 text-left hover:underline" title="Show in the preview"
                onClick={() => onSelect(file)}>
                <div className="truncate font-medium text-[#972e26]">{file.file_name}</div>
                <div className="truncate text-muted-foreground">
                  {formatSize(file.file_size)} · {file.uploaded_by} · {formatDateTime(file.creation)}
                </div>
                {file.signed_by.length > 0 && (
                  <div className="truncate text-emerald-700">Signed by {file.signed_by.join(", ")}</div>
                )}
              </button>
              {file.pages > 0 && file.signed_by.length > 0 && (
                <Button variant="ghost" size="sm" className="h-7 shrink-0 px-2 text-xs"
                  onClick={() => downloadSignedCopy(name, file).catch((e) => toast.error(errorMessage(e, "Could not create the signed copy.")))}>
                  <FileCheck2 className="h-3.5 w-3.5" /> Signed copy
                </Button>
              )}
              <Button variant="ghost" size="icon" className="h-6 w-6" aria-label={`Download ${file.file_name}`} title="Download"
                onClick={() => downloadAttachment(name, file).catch((e) => toast.error(errorMessage(e, (e as Error).message)))}>
                <Download className="h-3.5 w-3.5" />
              </Button>
              {file.can_remove && (
                <Button variant="ghost" size="icon" className="h-6 w-6" aria-label={`Remove ${file.file_name}`} disabled={remove.isPending}
                  onClick={() => remove.mutate({ name, file: file.name }, { onError: (e) => toast.error(errorMessage(e, "Could not remove the file.")) })}>
                  <X className="h-3.5 w-3.5" />
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
