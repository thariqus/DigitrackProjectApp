import type { AdhocApprover, PageComment, SignaturePlacement } from "@/types/adhoc";

import { formatDateTime } from "./shared";

// Text sizes are a share of the page's shorter side; helpers/pdf_stamp.py prints the same ones.
const COMMENT_TEXT = "text-[1.5cqmin] leading-tight";

/** The small lines under a signature: name, employee ID and time. */
export function SignatureCaption({ lines }: { lines: string[] }) {
  return (
    <div className="pointer-events-none absolute left-1/2 top-full -translate-x-1/2 whitespace-nowrap pt-[0.3cqmin] text-center text-[1.2cqmin] leading-tight text-slate-600">
      {lines.map((line) => <div key={line}>{line}</div>)}
    </div>
  );
}

/** Who wrote a comment: its first line, on screen and on the signed copy. */
export const CommentAuthor = ({ name }: { name: string }) => <div className="break-words font-semibold text-[#972e26]">{name}</div>;

export const captionOf = (name: string, employee: string, signedOn: string) => [name, `Emp ID: ${employee}`, signedOn];

const boxes = <T extends { file: string; page: number }>(value: string | null, file: string, page: number): T[] =>
  (JSON.parse(value || "[]") as T[]).filter((b) => b.file === file && b.page === page);

/** Signatures and comments that approvers already put on this page. */
export function PageStamps({ approvers, file, page }: { approvers: AdhocApprover[]; file: string; page: number }) {
  return approvers.filter((a) => a.signature).map((a) => (
    <div key={a.name} className="pointer-events-none">
      {boxes<SignaturePlacement>(a.signature_placements, file, page).map((p, i) => (
        <div key={i} className="absolute" style={{ left: `${p.x * 100}%`, top: `${p.y * 100}%`, width: `${p.w * 100}%`, height: `${p.h * 100}%` }}>
          <img src={a.signature!} alt={`Signature of ${a.approver_name}`} className="h-full w-full object-contain" />
          <SignatureCaption lines={captionOf(a.approver_name, a.approver, formatDateTime(a.signed_on))} />
        </div>
      ))}
      {boxes<PageComment>(a.signature_comments, file, page).map((c, i) => (
        <div key={i}
          className={`absolute whitespace-pre-wrap break-words border border-amber-300 bg-amber-50 p-[0.75cqmin] text-slate-900 ${COMMENT_TEXT}`}
          style={{ left: `${c.x * 100}%`, top: `${c.y * 100}%`, width: `${c.w * 100}%` }}>
          <CommentAuthor name={a.approver_name} />
          {c.text}
        </div>
      ))}
    </div>
  ));
}
