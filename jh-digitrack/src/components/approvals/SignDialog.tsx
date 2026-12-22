import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Download, FileText, Loader2, PenLine, Plus, ShieldCheck, ZoomIn, ZoomOut } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { downloadAttachment, fetchAttachmentBytes, useActOnRequest, useMySignature, useSaveMySignature } from "@/hooks/adhoc";
import type { AdhocAttachment, AdhocRequest, SignaturePlacement } from "@/types/adhoc";
import { errorMessage } from "@/utils/server-message";

import { PdfPage, usePdfDocument } from "./PdfPage";
import { SignatureMaker } from "./SignatureMaker";
import { SignatureStamp } from "./SignatureStamp";

interface SignDialogProps {
  request: AdhocRequest;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialRemarks: string;
  onDone: () => void;
}

// Where a new signature goes: the lower right of the page.
const DEFAULT_BOX = { x: 0.6, y: 0.86, w: 0.3, h: 0.09 };
// Zoom is relative to the page fitted in the viewer (1 = whole page visible).
const ZOOM_STEPS = [0.5, 0.75, 1, 1.25, 1.5, 2, 2.5, 3];
let nextId = 0;
const newPlacement = (file: string, page: number): SignaturePlacement => ({ id: `p${nextId++}`, file, page, ...DEFAULT_BOX });

/** Review the attachments, place my signature on the PDFs, and approve. */
export function SignDialog({ request, open, onOpenChange, initialRemarks, onDone }: SignDialogProps) {
  const pdfs = request.attachments.filter((a) => a.is_pdf && a.pages > 0);
  const others = request.attachments.filter((a) => !(a.is_pdf && a.pages > 0));
  const { data: savedSignature, isLoading: loadingSignature } = useMySignature();
  const saveSignature = useSaveMySignature();
  const act = useActOnRequest();

  const [fileName, setFileName] = useState<string | null>(null);
  const [page, setPage] = useState(0);
  const [placements, setPlacements] = useState<SignaturePlacement[]>([]);
  const [remarks, setRemarks] = useState(initialRemarks);
  const [redraw, setRedraw] = useState(false);
  const [padImage, setPadImage] = useState<string | null>(null);
  const [confirmed, setConfirmed] = useState(false);

  // Each open starts fresh: one signature on the last page of every PDF, which the approver can move.
  useEffect(() => {
    if (!open) return;
    setFileName(pdfs[0]?.name ?? null);
    setPage(pdfs[0] ? pdfs[0].pages - 1 : 0);
    setPlacements(pdfs.map((f) => newPlacement(f.name, f.pages - 1)));
    setRemarks(initialRemarks);
    setRedraw(false);
    setConfirmed(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const file = pdfs.find((f) => f.name === fileName) ?? null;
  const usingPad = redraw || (!loadingSignature && !savedSignature);
  const image = usingPad ? null : savedSignature ?? null;
  const busy = act.isPending || saveSignature.isPending;

  const choose = (f: AdhocAttachment) => {
    setFileName(f.name);
    setPage(0);
  };

  const submit = async () => {
    if (!confirmed) return toast.error("Tick the box to confirm you reviewed the attachments.");
    if (!placements.length) return toast.error("Place your signature on at least one PDF.");
    let signature = image;
    if (usingPad) {
      const drawn = padImage;
      if (!drawn) return toast.error("Draw or type your signature first.");
      try {
        signature = await saveSignature.mutateAsync(drawn);
      } catch (e) {
        return toast.error(errorMessage(e, "Could not save your signature."));
      }
    }
    act.mutate(
      { name: request.name, action: "approve", remarks: remarks.trim(), signature: signature!, placements },
      {
        onSuccess: () => {
          toast.success("Signed and approved.");
          onOpenChange(false);
          onDone();
        },
        onError: (e) => toast.error(errorMessage(e, "Could not sign the request.")),
      },
    );
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !busy && onOpenChange(next)}>
      <DialogContent className="flex h-[92dvh] max-w-[min(1200px,96vw)] flex-col gap-3 sm:max-w-[min(1200px,96vw)]">
        <DialogHeader className="shrink-0">
          <DialogTitle className="flex items-center gap-2"><PenLine className="h-5 w-5 text-[#972e26]" /> Review and sign {request.name}</DialogTitle>
          <DialogDescription>
            Open each attachment, drag your signature to where it belongs (add more on other pages if needed), then approve.
          </DialogDescription>
        </DialogHeader>

        <div className="flex min-h-0 flex-1 flex-col gap-3 lg:flex-row">
          <aside className="flex min-h-0 shrink-0 flex-col gap-3 overflow-y-auto lg:w-80">
            <FileList pdfs={pdfs} others={others} current={fileName} placements={placements} request={request} onChoose={choose} />
            <section className="space-y-2">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold">Your signature</h3>
                {savedSignature && (
                  <button type="button" className="text-xs text-[#972e26] hover:underline" onClick={() => setRedraw((v) => !v)}>
                    {redraw ? "Use saved" : "New signature"}
                  </button>
                )}
              </div>
              {usingPad ? (
                <>
                  <SignatureMaker onChange={setPadImage} />
                  <p className="text-xs text-muted-foreground">It is saved as your signature for next time.</p>
                </>
              ) : (
                <div className="rounded-md border bg-white p-2">
                  {image ? <img src={image} alt="Your saved signature" className="mx-auto h-14 object-contain" /> : <Loader2 className="mx-auto h-4 w-4 animate-spin" />}
                </div>
              )}
            </section>
            <Textarea value={remarks} onChange={(e) => setRemarks(e.target.value)} placeholder="Remarks (optional)"
              className="h-20 shrink-0 resize-none overflow-y-auto" />
            <label className="flex items-start gap-2 text-xs">
              <input type="checkbox" className="mt-0.5 accent-[#972e26]" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />
              I have reviewed this request and its attachments, and I sign and approve it.
            </label>
            {!placements.length && (
              <p className="text-xs text-[#972e26]">
                {pdfs.length ? "Place your signature on at least one PDF to approve." : "There is no PDF to sign. Ask the requester to attach one, or reject the request."}
              </p>
            )}
            <Button className="shrink-0 bg-[#972e26] text-white hover:bg-[#972e26]/90" onClick={submit}
              disabled={busy || !confirmed || !placements.length || (usingPad && !padImage)}>
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <ShieldCheck className="h-4 w-4" />} Sign and approve
            </Button>
          </aside>

          <PdfWorkspace
            request={request}
            file={file}
            page={page}
            setPage={setPage}
            image={image ?? padImage}
            placements={placements}
            setPlacements={setPlacements}
          />
        </div>
      </DialogContent>
    </Dialog>
  );
}

interface FileListProps {
  pdfs: AdhocAttachment[];
  others: AdhocAttachment[];
  current: string | null;
  placements: SignaturePlacement[];
  request: AdhocRequest;
  onChoose: (f: AdhocAttachment) => void;
}

function FileList({ pdfs, others, current, placements, request, onChoose }: FileListProps) {
  if (!pdfs.length && !others.length) {
    return <p className="rounded-md border bg-slate-50 p-2 text-xs text-muted-foreground">No attachments.</p>;
  }
  return (
    <section className="space-y-1">
      <h3 className="text-sm font-semibold">Attachments</h3>
      {pdfs.map((f) => {
        const count = placements.filter((p) => p.file === f.name).length;
        return (
          <button key={f.name} type="button" onClick={() => onChoose(f)}
            className={cn("flex w-full items-center gap-2 rounded-md border px-2 py-1.5 text-left text-xs", current === f.name ? "border-[#972e26] bg-[#972e26]/5" : "hover:bg-slate-50")}>
            <FileText className="h-4 w-4 shrink-0 text-[#972e26]" />
            <span className="min-w-0 flex-1 truncate font-medium">{f.file_name}</span>
            <span className="shrink-0 text-muted-foreground">{count ? `${count} signature${count > 1 ? "s" : ""}` : "signature page only"}</span>
          </button>
        );
      })}
      {others.map((f) => (
        <button key={f.name} type="button" onClick={() => downloadAttachment(request.name, f).catch((e) => toast.error(errorMessage(e, "Could not download.")))}
          className="flex w-full items-center gap-2 rounded-md border px-2 py-1.5 text-left text-xs hover:bg-slate-50" title="Download to review; not a PDF, so it is signed by its fingerprint only">
          <Download className="h-4 w-4 shrink-0 text-muted-foreground" />
          <span className="min-w-0 flex-1 truncate">{f.file_name}</span>
          <span className="shrink-0 text-muted-foreground">review</span>
        </button>
      ))}
    </section>
  );
}

interface PdfWorkspaceProps {
  request: AdhocRequest;
  file: AdhocAttachment | null;
  page: number;
  setPage: (page: number) => void;
  image: string | null;
  placements: SignaturePlacement[];
  setPlacements: React.Dispatch<React.SetStateAction<SignaturePlacement[]>>;
}

/** The chosen PDF, one page at a time, with my signature boxes on the page. */
function PdfWorkspace({ request, file, page, setPage, image, placements, setPlacements }: PdfWorkspaceProps) {
  const [bytes, setBytes] = useState<Uint8Array | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const area = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState({ width: 600, height: 800 });
  const [zoom, setZoom] = useState(1);
  const { doc, error } = usePdfDocument(bytes);
  const zoomBy = (dir: 1 | -1) => setZoom((z) => {
    const i = ZOOM_STEPS.indexOf(z) + dir;
    return ZOOM_STEPS[Math.min(ZOOM_STEPS.length - 1, Math.max(0, i))];
  });

  useEffect(() => {
    if (!file) return;
    setBytes(null);
    setLoadError(null);
    fetchAttachmentBytes(request.name, file.name).then(setBytes, (e) => setLoadError((e as Error).message));
  }, [file, request.name]);

  // Draw the page as wide as the space allows (capped so a page stays readable).
  useEffect(() => {
    const el = area.current;
    if (!el) return;
    // The area has p-4 padding; keep the page a little inside it.
    const observer = new ResizeObserver(([entry]) =>
      setFit({ width: Math.max(240, entry.contentRect.width - 8), height: Math.max(300, entry.contentRect.height - 8) }));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const onPage = useMemo(() => placements.filter((p) => file && p.file === file.name && p.page === page), [placements, file, page]);
  const pages = file?.pages ?? 0;

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-md border bg-slate-100">
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b bg-white p-2">
        <span className="min-w-0 flex-1 truncate text-sm font-medium">{file?.file_name ?? "No PDF to sign"}</span>
        {file && (
          <>
            <Button variant="ghost" size="icon" className="h-8 w-8" aria-label="Previous page" disabled={page === 0} onClick={() => setPage(page - 1)}>
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <span className="text-sm tabular-nums">Page {page + 1} of {pages}</span>
            <Button variant="ghost" size="icon" className="h-8 w-8" aria-label="Next page" disabled={page >= pages - 1} onClick={() => setPage(page + 1)}>
              <ChevronRight className="h-4 w-4" />
            </Button>
            <div className="flex items-center rounded-md border">
              <Button variant="ghost" size="icon" className="h-8 w-8" aria-label="Zoom out" disabled={zoom === ZOOM_STEPS[0]} onClick={() => zoomBy(-1)}>
                <ZoomOut className="h-4 w-4" />
              </Button>
              <button type="button" className="w-12 text-center text-xs tabular-nums hover:underline" title="Fit the page" onClick={() => setZoom(1)}>
                {Math.round(zoom * 100)}%
              </button>
              <Button variant="ghost" size="icon" className="h-8 w-8" aria-label="Zoom in" disabled={zoom === ZOOM_STEPS[ZOOM_STEPS.length - 1]} onClick={() => zoomBy(1)}>
                <ZoomIn className="h-4 w-4" />
              </Button>
            </div>
            <Button variant="outline" size="sm" disabled={!image}
              onClick={() => setPlacements((all) => [...all, newPlacement(file.name, page)])}>
              <Plus className="h-4 w-4" /> Sign on this page
            </Button>
          </>
        )}
      </div>
      <div ref={area} className="min-h-0 flex-1 overflow-auto p-4">
        {!file ? (
          <p className="p-6 text-center text-sm text-muted-foreground">There is no PDF to sign.</p>
        ) : loadError || error ? (
          <p className="p-6 text-center text-sm text-[#972e26]">{loadError || error}</p>
        ) : !doc ? (
          <Loader2 className="mx-auto mt-10 h-6 w-6 animate-spin text-muted-foreground" />
        ) : (
          <PdfPage doc={doc} page={page} width={fit.width * zoom} height={fit.height * zoom}>
            {image && onPage.map((p) => (
              <SignatureStamp key={p.id} placement={p} image={image}
                onChange={(next) => setPlacements((all) => all.map((a) => (a.id === p.id ? next : a)))}
                onRemove={() => setPlacements((all) => all.filter((a) => a.id !== p.id))} />
            ))}
          </PdfPage>
        )}
      </div>
    </div>
  );
}
