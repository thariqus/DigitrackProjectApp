import { useEffect, useState } from "react";
import { Download, FileText, Loader2, MessageSquarePlus, PenLine, ShieldCheck } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { downloadAttachment, useActOnRequest, useAttachmentBytes, useMySignature, useSaveMySignature } from "@/hooks/adhoc";
import { useCurrentJhUser } from "@/hooks/auth";
import type { AdhocAttachment, AdhocRequest, PageComment, SignaturePlacement } from "@/types/adhoc";
import { errorMessage } from "@/utils/server-message";

import { CommentBox } from "./CommentBox";
import { captionOf, PageStamps } from "./PageStamps";
import { PdfScroller } from "./PdfScroller";
import { formatDateTime } from "./shared";
import { SignatureMaker } from "./SignatureMaker";
import { SignatureStamp } from "./SignatureStamp";

interface SignDialogProps {
  request: AdhocRequest;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialRemarks: string;
  onDone: () => void;
}

/** What I put on the PDF pages before approving. */
interface PageMarks {
  placements: SignaturePlacement[];
  comments: PageComment[];
}

const NO_MARKS: PageMarks = { placements: [], comments: [] };
// Where a new signature or comment starts: the lower part of the page, near the pen that adds it.
const DEFAULT_BOX = { x: 0.6, y: 0.82, w: 0.3, h: 0.08 };
const DEFAULT_COMMENT = { x: 0.1, y: 0.82, w: 0.35 };
let lastId = 0;
const newId = () => `m${++lastId}`;

/** Review the attachments, place my signature on the PDFs, and approve. */
export function SignDialog({ request, open, onOpenChange, initialRemarks, onDone }: SignDialogProps) {
  const pdfs = request.attachments.filter((a) => a.is_pdf && a.pages > 0);
  const others = request.attachments.filter((a) => !(a.is_pdf && a.pages > 0));
  const { data: savedSignature, isLoading: loadingSignature } = useMySignature();
  const saveSignature = useSaveMySignature();
  const act = useActOnRequest();

  const [fileName, setFileName] = useState<string | null>(null);
  const [marks, setMarks] = useState(NO_MARKS);
  const [remarks, setRemarks] = useState(initialRemarks);
  const [redraw, setRedraw] = useState(false);
  const [padImage, setPadImage] = useState<string | null>(null);
  const [confirmed, setConfirmed] = useState(false);

  // Each open starts fresh; the approver picks the pages to sign with the pen at the end of each page.
  useEffect(() => {
    if (!open) return;
    setFileName(pdfs[0]?.name ?? null);
    setMarks(NO_MARKS);
    setRemarks(initialRemarks);
    setRedraw(false);
    setConfirmed(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const file = pdfs.find((f) => f.name === fileName) ?? null;
  const usingPad = redraw || (!loadingSignature && !savedSignature);
  const image = usingPad ? null : savedSignature ?? null;
  const busy = act.isPending || saveSignature.isPending;

  const { placements, comments } = marks;

  const submit = async () => {
    if (!confirmed) return toast.error("Tick the box to confirm you reviewed the attachments.");
    if (!placements.length) return toast.error("Place your signature on at least one PDF.");
    if (comments.some((c) => !c.text.trim())) return toast.error("Write your comment, or remove its box.");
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
      { name: request.name, action: "approve", remarks: remarks.trim(), signature: signature!, placements, comments },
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
            Scroll through each PDF and click Sign at the end of a page to put your signature on it. Drag it where it belongs, add comments if needed, then approve.
          </DialogDescription>
        </DialogHeader>

        <div className="flex min-h-0 flex-1 flex-col gap-3 lg:flex-row">
          <aside className="flex min-h-0 shrink-0 flex-col gap-3 overflow-y-auto lg:w-80">
            <FileList pdfs={pdfs} others={others} current={fileName} placements={placements} request={request} onChoose={(f) => setFileName(f.name)} />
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
                {pdfs.length ? "Click Sign at the end of a page to place your signature." : "There is no PDF to sign. Ask the requester to attach one, or reject the request."}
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
            image={image ?? padImage}
            marks={marks}
            setMarks={setMarks}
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
            <span className="shrink-0 text-muted-foreground">{count ? `${count} signature${count > 1 ? "s" : ""}` : "not signed yet"}</span>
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
  image: string | null;
  marks: PageMarks;
  setMarks: React.Dispatch<React.SetStateAction<PageMarks>>;
}

/** The chosen PDF as one scrolling document. The pen at the end of each page puts my signature on it. */
function PdfWorkspace({ request, file, image, marks, setMarks }: PdfWorkspaceProps) {
  const { data: bytes, error } = useAttachmentBytes(request.name, file?.name ?? "", !!file);
  const { data: me } = useCurrentJhUser();
  if (!file) return <p className="flex-1 rounded-md border p-6 text-center text-sm text-muted-foreground">There is no PDF to sign.</p>;

  const mine = request.approvers.find((a) => a.name === request.my_turn);
  const actsForSomeone = !!me && !!mine && me.name !== mine.approver;
  const caption = captionOf(
    (mine?.approver_name ?? "") + (actsForSomeone ? ` (by ${me.full_name})` : ""), mine?.approver ?? "", formatDateTime(new Date().toISOString()));
  const onPage = <T extends { file: string; page: number }>(items: T[], page: number) => items.filter((i) => i.file === file.name && i.page === page);
  const change = <K extends keyof PageMarks>(key: K, next: PageMarks[K][number]) =>
    setMarks((m) => ({ ...m, [key]: m[key].map((i) => (i.id === next.id ? next : i)) }));
  const remove = (key: keyof PageMarks, id: string) => setMarks((m) => ({ ...m, [key]: m[key].filter((i) => i.id !== id) }));

  const sign = (page: number) => {
    if (!image) return toast.error("Draw or type your signature first.");
    setMarks((m) => ({ ...m, placements: [...m.placements, { id: newId(), file: file.name, page, ...DEFAULT_BOX }] }));
  };
  const comment = (page: number, at = DEFAULT_COMMENT) =>
    setMarks((m) => ({ ...m, comments: [...m.comments, { id: newId(), file: file.name, page, text: "", ...at }] }));
  /** A comment added from a signature starts just above it. */
  const commentOn = (p: SignaturePlacement) =>
    comment(p.page, { x: Math.min(p.x, 1 - DEFAULT_COMMENT.w), y: Math.max(0.02, p.y - 0.08), w: DEFAULT_COMMENT.w });

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-md border">
      {error ? (
        <p className="p-6 text-center text-sm text-[#972e26]">{(error as Error).message}</p>
      ) : !bytes ? (
        <Loader2 className="mx-auto mt-10 h-6 w-6 animate-spin text-muted-foreground" />
      ) : (
        <PdfScroller
          key={file.name}
          bytes={bytes}
          title={file.file_name}
          overlay={(page) => (
            <>
              <PageStamps approvers={request.approvers} file={file.name} page={page} />
              {image && onPage(marks.placements, page).map((p) => (
                <SignatureStamp key={p.id} placement={p} image={image} caption={caption} onChange={(next) => change("placements", next)}
                  onRemove={() => remove("placements", p.id)} onComment={() => commentOn(p)} />
              ))}
              {onPage(marks.comments, page).map((c) => (
                <CommentBox key={c.id} comment={c} onChange={(next) => change("comments", next)} onRemove={() => remove("comments", c.id)} />
              ))}
            </>
          )}
          pageActions={(page) => (
            <>
              <Button variant="outline" size="sm" className="h-7 bg-white px-2 text-xs" aria-label={`Comment on page ${page + 1}`} onClick={() => comment(page)}>
                <MessageSquarePlus className="h-3.5 w-3.5" /> Comment
              </Button>
              <Button size="sm" className="h-7 bg-[#972e26] px-2 text-xs text-white hover:bg-[#972e26]/90" aria-label={`Sign page ${page + 1}`} onClick={() => sign(page)}>
                <PenLine className="h-3.5 w-3.5" /> Sign
              </Button>
            </>
          )}
        />
      )}
    </div>
  );
}
