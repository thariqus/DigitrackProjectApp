import { useEffect, useState } from "react";
import { Check, FileText, Loader2, MessageSquarePlus, PenLine, ShieldCheck, X } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { useActOnRequest, useAttachmentBytes, useMySignature, useSaveMySignature } from "@/hooks/adhoc";
import { useCurrentJhUser } from "@/hooks/auth";
import type { AdhocApprover, AdhocAttachment, AdhocRequest, PageComment, SignaturePlacement } from "@/types/adhoc";
import { errorMessage } from "@/utils/server-message";

import { FileContent } from "./AttachmentPreview";
import { CommentBox } from "./CommentBox";
import { captionOf, PageStamps } from "./PageStamps";
import { PdfScroller } from "./PdfScroller";
import { ReasonDialog } from "./ReasonDialog";
import { formatDateTime } from "./shared";
import { SignatureMaker } from "./SignatureMaker";
import { SignatureStamp } from "./SignatureStamp";
import { useCloseGuard } from "./useCloseGuard";

interface ReviewDialogProps {
  request: AdhocRequest;
  /** The approver row I decide on. */
  turn: AdhocApprover;
  open: boolean;
  onOpenChange: (open: boolean) => void;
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
// Comments grow with their text and signatures have a caption below, so leave this much room for each.
const COMMENT_ROOM = 0.08;
const CAPTION_ROOM = 0.05;
let lastId = 0;
const newId = () => `m${++lastId}`;

interface Area { x: number; y: number; w: number; h: number }
const signatureArea = ({ x, y, w, h }: Area): Area => ({ x, y, w, h: h + CAPTION_ROOM });
const commentArea = ({ x, y, w }: Omit<Area, "h">): Area => ({ x, y, w, h: COMMENT_ROOM });
const overlaps = (a: Area, b: Area) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/** Moves a new box up the page until it covers nothing that is already there; a full page keeps the start. */
function freeY(area: Area, taken: Area[]) {
  for (let y = area.y; y >= 0.02; y -= 0.02) {
    if (!taken.some((t) => overlaps({ ...area, y }, t))) return y;
  }
  return area.y;
}

/** The review page: read the attachments, sign them when asked to, then approve or reject. */
export function ReviewDialog({ request, turn, open, onOpenChange }: ReviewDialogProps) {
  const mustSign = !!turn.sign_required;
  const { attachments } = request;
  const { data: savedSignature, isLoading: loadingSignature } = useMySignature();
  const saveSignature = useSaveMySignature();
  const act = useActOnRequest();
  const { data: me } = useCurrentJhUser();
  const actsForSomeone = !!me && me.name !== turn.approver;

  const [fileName, setFileName] = useState<string | null>(null);
  const [marks, setMarks] = useState(NO_MARKS);
  const [remarks, setRemarks] = useState("");
  const [redraw, setRedraw] = useState(false);
  const [padImage, setPadImage] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState(false);
  // The attachments I have been shown; approving is refused when the request has others by then.
  const [filesSeen, setFilesSeen] = useState<string[]>([]);

  // Each open starts fresh, on the first document that can be signed.
  useEffect(() => {
    if (!open) return;
    setFileName((attachments.find((a) => a.pages > 0) ?? attachments[0])?.name ?? null);
    setMarks(NO_MARKS);
    setRemarks("");
    setRedraw(false);
    setRejecting(false);
    setPadImage(null);
    setFilesSeen(attachments.map((a) => a.name));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const { placements, comments } = marks;
  const filesChanged = open && filesSeen.length + attachments.length > 0
    && [...filesSeen].sort().join() !== attachments.map((a) => a.name).sort().join();
  /** Go on with the files as they are now; marks on a file that is gone go with it. */
  const acceptFiles = () => {
    const names = attachments.map((a) => a.name);
    const kept = <T extends { file: string }>(items: T[]) => items.filter((i) => names.includes(i.file));
    const added = attachments.find((a) => !filesSeen.includes(a.name));
    setMarks((m) => ({ placements: kept(m.placements), comments: kept(m.comments) }));
    setFilesSeen(names);
    if (added) setFileName(added.name);
    else if (!fileName || !names.includes(fileName)) setFileName((attachments.find((a) => a.pages > 0) ?? attachments[0])?.name ?? null);
  };
  // The requester can stop asking for my signature while I am in here; what I placed stays, and I choose.
  const waived = !mustSign && placements.length + comments.length > 0;
  const signing = mustSign || waived;

  const file = attachments.find((f) => f.name === fileName) ?? null;
  const hasFileToSign = attachments.some((a) => a.pages > 0);
  const usingPad = redraw || (!loadingSignature && !savedSignature);
  const image = usingPad ? null : savedSignature ?? null;
  const busy = act.isPending || saveSignature.isPending;

  const { requestClose, guard } = useCloseGuard({
    dirty: placements.length + comments.length > 0 || !!remarks.trim() || (usingPad && !!padImage),
    busy, onOpenChange,
    title: "Close without deciding?", message: "Your signature placement, comments and remarks on this page will be lost.",
  });

  const decide = (action: "approve" | "reject", text: string, done: string, signed = {}) => act.mutate(
    { name: request.name, action, remarks: text.trim(), ...(action === "approve" ? { filesSeen } : {}), ...signed },
    {
      onSuccess: () => {
        toast.success(done);
        onOpenChange(false);
      },
      onError: (e) => toast.error(errorMessage(e, "Could not save your decision.")),
    },
  );

  const signAndApprove = async () => {
    if (!placements.length) return toast.error("Place your signature on at least one document.");
    if (comments.some((c) => !c.text.trim())) return toast.error("Write your comment, or remove its box.");
    let signature = image;
    if (usingPad) {
      if (!padImage) return toast.error("Draw, type or upload your signature first.");
      try {
        signature = await saveSignature.mutateAsync(padImage);
      } catch (e) {
        return toast.error(errorMessage(e, "Could not save your signature."));
      }
    }
    decide("approve", remarks, "Signed and approved.", { signature: signature!, placements, comments });
  };

  return (
    <Dialog open={open} onOpenChange={requestClose}>
      <DialogContent className="flex h-[92dvh] max-w-[min(1200px,96vw)] flex-col gap-3 sm:max-w-[min(1200px,96vw)]">
        <DialogHeader className="shrink-0">
          <DialogTitle className="flex items-center gap-2">
            <PenLine className="h-5 w-5 text-[#972e26]" /> {signing ? "Review and sign" : "Review"} {request.name}
            {actsForSomeone && <span className="text-sm font-normal text-[#972e26]">on behalf of {turn.approver_name}</span>}
          </DialogTitle>
          <DialogDescription>
            {signing
              ? "Scroll through each document and click Sign at the end of a page to put your signature on it. Drag it where it belongs, add comments if needed, then approve."
              : "Read the documents, then approve or reject. No signature is needed."}
          </DialogDescription>
        </DialogHeader>

        {/* On a phone everything scrolls together: files and signature, the document, then the decision, which stays in view. */}
        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto lg:flex-row lg:overflow-visible">
          <aside className="contents lg:flex lg:min-h-0 lg:w-80 lg:shrink-0 lg:flex-col lg:gap-3">
            <div className="flex shrink-0 flex-col gap-3 lg:min-h-0 lg:flex-1 lg:shrink lg:overflow-y-auto [&>*]:shrink-0">
              {filesChanged && (
                <div role="alert" className="space-y-2 rounded-md border border-[#972e26]/40 bg-[#972e26]/5 p-3 text-xs">
                  <p>
                    The files changed while you were reviewing.
                    {marks.placements.some((p) => !attachments.some((a) => a.name === p.file)) && " A file you signed was removed, so that signature is dropped."}
                    {" "}Check them before you approve.
                  </p>
                  <Button variant="outline" size="sm" className="w-full bg-white" onClick={acceptFiles}>Show me the files as they are now</Button>
                </div>
              )}
              {waived && (
                <div role="status" className="space-y-2 rounded-md border bg-slate-50 p-3 text-xs">
                  <p>The requester no longer needs your signature. Approve without it, or sign anyway.</p>
                  <Button variant="outline" size="sm" className="w-full bg-white" onClick={() => decide("approve", remarks, "Approved.")} disabled={busy || filesChanged}>
                    <Check className="h-4 w-4" /> Approve without signing
                  </Button>
                </div>
              )}
              <FileList files={attachments} current={fileName} placements={placements} signing={signing} onChoose={(f) => setFileName(f.name)} />
              {signing && (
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
              )}
            </div>
            {/* Always in view, however long the list and the signature pad are. */}
            <div className="sticky bottom-0 z-20 order-last shrink-0 space-y-2 border-t bg-background pt-3 lg:static lg:order-none">
              <Textarea value={remarks} onChange={(e) => setRemarks(e.target.value)} aria-label="Remarks" placeholder="Remarks (optional)"
                className="h-16 min-h-0 resize-none overflow-y-auto [field-sizing:fixed]" />
              {signing && !placements.length && (
                <p className="text-xs text-[#972e26]">
                  {hasFileToSign ? "Click Sign at the end of a page to place your signature." : "There is no document to sign. Ask the requester to attach one, or reject the request."}
                </p>
              )}
              <div className="flex gap-2">
                <Button variant="outline" onClick={() => setRejecting(true)} disabled={busy}><X className="h-4 w-4" /> Reject</Button>
                <Button className="flex-1 bg-[#972e26] text-white hover:bg-[#972e26]/90"
                  onClick={signing ? signAndApprove : () => decide("approve", remarks, "Approved.")}
                  disabled={busy || filesChanged || (signing && (!placements.length || (usingPad && !padImage)))}>
                  {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : signing ? <ShieldCheck className="h-4 w-4" /> : <Check className="h-4 w-4" />}
                  {signing ? "Sign and approve" : "Approve"}
                </Button>
              </div>
            </div>
          </aside>

          {file && !file.pages ? (
            <div className="flex h-[65dvh] min-w-0 shrink-0 flex-col overflow-hidden rounded-md border lg:h-auto lg:min-h-0 lg:flex-1 lg:shrink">
              <FileContent key={file.name} request={request} file={file} />
            </div>
          ) : (
            <PdfWorkspace request={request} turn={turn} file={file} image={image ?? padImage} marks={marks} setMarks={setMarks} signing={signing} />
          )}
        </div>
        <ReasonDialog open={rejecting} onOpenChange={setRejecting} initialReason={remarks} busy={act.isPending}
          title="Reason for rejection" description="The requester sees this reason and can edit and resubmit the request."
          placeholder="Why are you rejecting this request?" confirmLabel="Reject" icon={X}
          onConfirm={(reason) => decide("reject", reason, "Rejected.")} />
        {guard}
      </DialogContent>
    </Dialog>
  );
}

interface FileListProps {
  files: AdhocAttachment[];
  current: string | null;
  placements: SignaturePlacement[];
  signing: boolean;
  onChoose: (f: AdhocAttachment) => void;
}

/** Every attachment; files that can be signed also show how often I signed them. */
function FileList({ files, current, placements, signing, onChoose }: FileListProps) {
  if (!files.length) return <p className="rounded-md border bg-slate-50 p-2 text-xs text-muted-foreground">No attachments.</p>;
  const note = (f: AdhocAttachment) => {
    if (!signing) return "";
    if (!f.pages) return "view only";
    const count = placements.filter((p) => p.file === f.name).length;
    return count ? `${count} signature${count > 1 ? "s" : ""}` : "not signed yet";
  };
  return (
    <section className="space-y-1">
      <h3 className="text-sm font-semibold">Attachments</h3>
      {files.map((f) => (
        <button key={f.name} type="button" onClick={() => onChoose(f)}
          className={cn("flex w-full items-center gap-2 rounded-md border px-2 py-1.5 text-left text-xs", current === f.name ? "border-[#972e26] bg-[#972e26]/5" : "hover:bg-slate-50")}>
          <FileText className="h-4 w-4 shrink-0 text-[#972e26]" />
          <span className="min-w-0 flex-1 truncate font-medium">{f.file_name}</span>
          <span className="shrink-0 text-muted-foreground">{note(f)}</span>
        </button>
      ))}
    </section>
  );
}

interface PdfWorkspaceProps {
  request: AdhocRequest;
  turn: AdhocApprover;
  file: AdhocAttachment | null;
  image: string | null;
  marks: PageMarks;
  setMarks: React.Dispatch<React.SetStateAction<PageMarks>>;
  /** Off: the pages are only there to read. */
  signing: boolean;
}

/** The chosen PDF as one scrolling document. The pen at the end of each page puts my signature on it. */
function PdfWorkspace({ request, turn, file, image, marks, setMarks, signing }: PdfWorkspaceProps) {
  const { data: bytes, error } = useAttachmentBytes(request.name, file?.name ?? "", { enabled: !!file, asPdf: true });
  const { data: me } = useCurrentJhUser();
  if (!file) return <p className="flex-1 rounded-md border p-6 text-center text-sm text-muted-foreground">{signing ? "There is no document to sign." : "There is no document to read."}</p>;

  const actsForSomeone = !!me && me.name !== turn.approver;
  const caption = captionOf(
    turn.approver_name + (actsForSomeone ? ` (by ${me.full_name})` : ""), turn.approver, formatDateTime(new Date().toISOString()));
  const onPage = <T extends { file: string; page: number }>(items: T[], page: number) => items.filter((i) => i.file === file.name && i.page === page);
  const change = <K extends keyof PageMarks>(key: K, next: PageMarks[K][number]) =>
    setMarks((m) => ({ ...m, [key]: m[key].map((i) => (i.id === next.id ? next : i)) }));
  const remove = (key: keyof PageMarks, id: string) => setMarks((m) => ({ ...m, [key]: m[key].filter((i) => i.id !== id) }));

  /** Everything on the page so far: what earlier approvers left, and mine. */
  const takenOn = (page: number): Area[] => {
    // By placement, not by signature: people in my level sign too, and theirs is hidden until the level is done.
    const earlier = request.approvers.filter((a) => a.signed_on);
    const saved = <T,>(value: string | null) => JSON.parse(value || "[]") as T[];
    return [
      ...onPage([...earlier.flatMap((a) => saved<SignaturePlacement>(a.signature_placements)), ...marks.placements], page).map(signatureArea),
      ...onPage([...earlier.flatMap((a) => saved<PageComment>(a.signature_comments)), ...marks.comments], page).map(commentArea),
    ];
  };

  const sign = (page: number) => {
    if (!image) return toast.error("Draw or type your signature first.");
    const y = freeY(signatureArea(DEFAULT_BOX), takenOn(page));
    setMarks((m) => ({ ...m, placements: [...m.placements, { id: newId(), file: file.name, page, ...DEFAULT_BOX, y }] }));
  };
  const comment = (page: number, at = DEFAULT_COMMENT) => {
    const y = freeY(commentArea(at), takenOn(page));
    setMarks((m) => ({ ...m, comments: [...m.comments, { id: newId(), file: file.name, page, text: "", ...at, y }] }));
  };
  /** A comment added from a signature starts just above it. */
  const commentOn = (p: SignaturePlacement) =>
    comment(p.page, { x: Math.min(p.x, 1 - DEFAULT_COMMENT.w), y: Math.max(0.02, p.y - 0.08), w: DEFAULT_COMMENT.w });

  return (
    <div className="flex h-[65dvh] min-w-0 shrink-0 flex-col overflow-hidden rounded-md border lg:h-auto lg:min-h-0 lg:flex-1 lg:shrink">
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
                <CommentBox key={c.id} comment={c} author={caption[0]} onChange={(next) => change("comments", next)} onRemove={() => remove("comments", c.id)} />
              ))}
            </>
          )}
          pageActions={signing ? (page) => (
            <>
              <Button variant="outline" size="sm" className="h-7 bg-white px-2 text-xs" aria-label={`Comment on page ${page + 1}`} onClick={() => comment(page)}>
                <MessageSquarePlus className="h-3.5 w-3.5" /> Comment
              </Button>
              <Button size="sm" className="h-7 bg-[#972e26] px-2 text-xs text-white hover:bg-[#972e26]/90" aria-label={`Sign page ${page + 1}`} onClick={() => sign(page)}>
                <PenLine className="h-3.5 w-3.5" /> Sign
              </Button>
            </>
          ) : undefined}
        />
      )}
    </div>
  );
}
