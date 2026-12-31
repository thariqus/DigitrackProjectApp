import { useEffect, useMemo, type ReactNode } from "react";
import { Download, FileText, Loader2, Maximize2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { downloadAttachment, useAttachmentBytes } from "@/hooks/adhoc";
import type { AdhocAttachment, AdhocRequest } from "@/types/adhoc";
import { errorMessage } from "@/utils/server-message";

import { PageStamps } from "./PageStamps";
import { PdfScroller } from "./PdfScroller";

const IMAGE_TYPES: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg" };
const extension = (name: string) => name.split(".").pop()!.toLowerCase();
/** PDF, Word, Excel and image files show as PDF pages; an image that does not convert shows as it is. */
const isPdf = (file: AdhocAttachment) => file.pages > 0;
const canPreview = (file: AdhocAttachment) => isPdf(file) || extension(file.file_name) in IMAGE_TYPES || extension(file.file_name) === "csv";

interface PreviewProps {
  request: AdhocRequest;
  file: AdhocAttachment;
}

/** The attachment itself: its pages with the signatures so far, or CSV text. Other types can only be downloaded. */
export function FileContent({ request, file, onExpand }: PreviewProps & { onExpand?: () => void }) {
  const { data: bytes, error } = useAttachmentBytes(request.name, file.name, { enabled: canPreview(file), asPdf: isPdf(file) });

  if (!canPreview(file)) {
    return (
      <Notice>
        <FileText className="h-8 w-8" />
        <p>There is no preview for {file.file_name}.</p>
        <Button variant="outline" size="sm" onClick={() => downloadAttachment(request.name, file).catch((e) => toast.error(errorMessage(e, "Could not download.")))}>
          <Download className="h-4 w-4" /> Download to open it
        </Button>
      </Notice>
    );
  }
  if (error) return <Notice>{(error as Error).message}</Notice>;
  if (!bytes) return <Notice><Loader2 className="h-6 w-6 animate-spin" /></Notice>;
  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      {isPdf(file) ? (
        <PdfScroller bytes={bytes} title={file.file_name} overlay={(page) => <PageStamps approvers={request.approvers} file={file.name} page={page} />} />
      ) : extension(file.file_name) === "csv" ? (
        <pre className="min-h-0 flex-1 overflow-auto bg-white p-3 text-xs">{new TextDecoder().decode(bytes)}</pre>
      ) : (
        <ImageContent bytes={bytes} file={file} />
      )}
      {onExpand && (
        <Button size="sm" variant="outline" className="absolute bottom-3 right-6 bg-white shadow" onClick={onExpand}>
          <Maximize2 className="h-4 w-4" /> Open full screen
        </Button>
      )}
    </div>
  );
}

function ImageContent({ bytes, file }: { bytes: Uint8Array; file: AdhocAttachment }) {
  const url = useMemo(() => URL.createObjectURL(new Blob([bytes as BlobPart], { type: IMAGE_TYPES[extension(file.file_name)] })), [bytes, file.file_name]);
  useEffect(() => () => URL.revokeObjectURL(url), [url]);
  return (
    <div className="min-h-0 flex-1 overflow-auto bg-slate-100 p-3">
      <img src={url} alt={file.file_name} className="mx-auto max-w-full shadow" />
    </div>
  );
}

const Notice = ({ children }: { children: ReactNode }) => (
  <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-2 bg-slate-50 p-6 text-center text-sm text-muted-foreground">{children}</div>
);

/** The preview beside the request; it fills the right side. */
export function InlinePreview({ onExpand, ...props }: PreviewProps & { onExpand: () => void }) {
  return (
    <section aria-label={`Preview of ${props.file.file_name}`} className="flex min-h-[60dvh] flex-1 flex-col overflow-hidden lg:min-h-0">
      <FileContent key={props.file.name} {...props} onExpand={onExpand} />
    </section>
  );
}

/** The same preview on a screen of its own. */
export function PreviewDialog({ request, file, onClose }: { request: AdhocRequest; file: AdhocAttachment | null; onClose: () => void }) {
  return (
    <Dialog open={!!file} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="flex h-[96dvh] max-w-[98vw] flex-col gap-2 p-3 sm:max-w-[98vw]">
        <DialogTitle className="truncate pr-8 text-base">{file?.file_name}</DialogTitle>
        <DialogDescription className="sr-only">Attachment preview</DialogDescription>
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-md border">
          {file && <FileContent request={request} file={file} />}
        </div>
      </DialogContent>
    </Dialog>
  );
}
