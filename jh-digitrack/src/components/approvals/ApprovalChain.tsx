import { useState, type ReactNode } from "react";
import { Check, PenLine, Pencil, Send, ShieldCheck, Trash2, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { AdhocApprover, AdhocRequest } from "@/types/adhoc";

import { MAX_LEVEL_NAME, SignToggle } from "./LevelParts";
import { groupByLevel, isOpenRow, type RequestLevel } from "./levels";
import { APPROVER_TONE, formatDateTime } from "./shared";

/** What the requester may change; each is left out when it is not allowed. */
export interface ChainActions {
  busy?: boolean;
  onRemove?: (row: AdhocApprover) => void;
  onRemoveLevel?: (level: RequestLevel) => void;
  onSetMustSign?: (row: AdhocApprover, mustSign: boolean) => void;
  onSetLevelSign?: (level: RequestLevel, mustSign: boolean) => void;
  onRename?: (level: RequestLevel, name: string) => void;
  /** Adds someone to a level that is not finished. */
  addTo?: (level: RequestLevel) => ReactNode;
}

/** The requester and each level, top to bottom, with the people of a level inside its box. */
export function ApprovalChain({ request, actions }: { request: AdhocRequest; actions: ChainActions }) {
  const levels = groupByLevel(request.approvers);
  const stillOpen = request.approvers.filter(isOpenRow).length;
  // Asking for a signature needs a file to sign; an existing ask can always be withdrawn.
  const hasFileToSign = request.attachments.some((a) => a.pages > 0);

  return (
    <ol>
      <li className="rounded-md border border-brand-100 bg-white px-3 py-2">
        <div className="flex items-center gap-2 text-sm font-medium"><Send className="h-3.5 w-3.5 text-brand-600" /> {request.requester_name}</div>
        <div className="text-xs text-muted-foreground">
          Requested {formatDateTime(request.requested_on)}
          {request.round > 1 && ` · round ${request.round}`}
        </div>
      </li>
      {levels.map((level, index) => (
        <LevelNode key={level.number} level={level} hasFileToSign={hasFileToSign} stillOpen={stillOpen} actions={actions}
          reached={!index || levels[index - 1].rows.every((r) => r.status === "Approved")}
          current={request.status === "Pending" && request.current_level === level.number} />
      ))}
    </ol>
  );
}

interface LevelNodeProps {
  level: RequestLevel;
  /** The level before it is done, so the line to it is dark. */
  reached: boolean;
  current: boolean;
  hasFileToSign: boolean;
  stillOpen: number;
  actions: ChainActions;
}

function LevelNode({ level, reached, current, hasFileToSign, stillOpen, actions }: LevelNodeProps) {
  const { rows, number } = level;
  const open = rows.filter(isOpenRow);
  const approved = rows.filter((r) => r.status === "Approved").length;
  const allSign = open.length > 0 && open.every((r) => r.sign_required);
  // Same rules as the server: at least one approver must stay to act, and whoever acted stays.
  const canRemoveOne = stillOpen > 1;
  const canRemoveLevel = open.length === rows.length && stillOpen > rows.length;

  return (
    <li aria-label={`Level ${number}`} aria-current={current ? "step" : undefined}>
      <span className={cn("mx-auto block h-4 w-0.5", reached ? "bg-brand-600" : "bg-brand-200")} />
      <div className={cn("rounded-lg border border-brand-200 bg-white", current && "border-brand-500 ring-1 ring-brand-300")}>
        <div className={cn("flex items-center gap-2 rounded-t-lg border-b border-brand-100 px-3 py-2", current ? "bg-brand-100" : "bg-brand-50")}>
          <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold", approved === rows.length || current ? "bg-brand-600 text-white" : "bg-brand-100 text-brand-700")}>
            Level {number}
          </span>
          <LevelName key={level.name} level={level} disabled={actions.busy} onRename={actions.onRename} />
          <span className="ml-auto shrink-0 text-xs text-brand-700">{approved} of {rows.length} approved</span>
          {actions.onRemoveLevel && canRemoveLevel && (
            <SmallButton label={`Remove level ${number}`} disabled={actions.busy} onClick={() => actions.onRemoveLevel!(level)}><Trash2 className="h-3.5 w-3.5" /></SmallButton>
          )}
        </div>
        {actions.onSetLevelSign && open.length > 1 && (hasFileToSign || allSign) && (
          <div className="flex justify-end px-3 pt-2">
            <SignToggle on={allSign} text="All must sign" label={`Everyone in level ${number} must sign`} disabled={actions.busy}
              onChange={(on) => actions.onSetLevelSign!(level, on)} />
          </div>
        )}
        <ul className="divide-y divide-brand-100 px-3">
          {rows.map((row) => (
            <Person key={row.name} row={row} busy={actions.busy}
              onRemove={actions.onRemove && canRemoveOne && isOpenRow(row) ? () => actions.onRemove!(row) : undefined}
              onSetMustSign={actions.onSetMustSign && isOpenRow(row) && (hasFileToSign || row.sign_required) ? (on) => actions.onSetMustSign!(row, on) : undefined} />
          ))}
        </ul>
        {actions.addTo && open.length > 0 && <div className="border-t border-brand-100 px-3 py-2">{actions.addTo(level)}</div>}
      </div>
    </li>
  );
}

/** The optional name of the level; the requester can change it in place. */
function LevelName({ level, disabled, onRename }: { level: RequestLevel; disabled?: boolean; onRename?: (level: RequestLevel, name: string) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  if (draft !== null && onRename) {
    const save = () => {
      setDraft(null);
      if (draft.trim() !== level.name) onRename(level, draft.trim());
    };
    return (
      <input autoFocus value={draft} maxLength={MAX_LEVEL_NAME} aria-label={`Name of level ${level.number}`} placeholder="e.g. Finance"
        onChange={(e) => setDraft(e.target.value)} onBlur={save}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
          if (e.key === "Escape") { e.stopPropagation(); setDraft(null); }
        }}
        className="min-w-0 flex-1 border-b border-brand-600 bg-transparent text-sm font-medium outline-none" />
    );
  }
  return (
    <>
      {level.name && <span className="min-w-0 truncate text-sm font-medium" title={level.name}>{level.name}</span>}
      {onRename && (
        <SmallButton label={`${level.name ? "Rename" : "Name"} level ${level.number}`} disabled={disabled} onClick={() => setDraft(level.name)}><Pencil className="h-3 w-3" /></SmallButton>
      )}
    </>
  );
}

function Person({ row, busy, onRemove, onSetMustSign }: { row: AdhocApprover; busy?: boolean; onRemove?: () => void; onSetMustSign?: (on: boolean) => void }) {
  const icon = row.status === "Approved" ? <Check className="h-3 w-3" /> : row.status === "Rejected" ? <X className="h-3 w-3" /> : null;
  return (
    <li className="py-2">
      <div className="flex items-center gap-2">
        <span className={cn("flex h-5 w-5 shrink-0 items-center justify-center rounded-full", APPROVER_TONE[row.status].dot)}>{icon}</span>
        <span className="min-w-0 truncate text-sm font-medium" title={row.approver_name}>{row.approver_name}</span>
        <span className={cn("ml-auto shrink-0 rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset", APPROVER_TONE[row.status].badge)}>{row.status}</span>
        {onRemove && <SmallButton label={`Remove ${row.approver_name}`} disabled={busy} onClick={onRemove}><Trash2 className="h-3.5 w-3.5" /></SmallButton>}
      </div>
      <div className="pl-7">
        <div className="text-xs text-muted-foreground">
          {row.approver}
          {row.reassigned_from && ` · reassigned from ${row.reassigned_from}`}
        </div>
        <Dates row={row} />
        <Signing row={row} disabled={busy} onChange={onSetMustSign} />
        {row.remarks && <p className="mt-1.5 whitespace-pre-wrap break-words rounded border border-brand-100 bg-brand-50 px-2 py-1 text-xs">{row.remarks}</p>}
      </div>
    </li>
  );
}

function SmallButton({ label, disabled, onClick, children }: { label: string; disabled?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <Button variant="ghost" size="icon" className="h-6 w-6 shrink-0 text-muted-foreground hover:text-brand-600" title={label} aria-label={label}
      disabled={disabled} onClick={onClick}>
      {children}
    </Button>
  );
}

function Dates({ row }: { row: AdhocApprover }) {
  if (!row.received_on && !row.action_on) return null;
  return (
    <dl className="mt-1 grid grid-cols-[auto_1fr] gap-x-2 text-xs">
      {row.received_on && <><dt className="text-muted-foreground">Asked</dt><dd>{formatDateTime(row.received_on)}</dd></>}
      {row.action_on && <><dt className="text-muted-foreground">{row.status}</dt><dd>{formatDateTime(row.action_on)}</dd></>}
    </dl>
  );
}

/** Signed (final), a switch for the requester, or a plain note for everyone else. */
function Signing({ row, onChange, disabled }: { row: AdhocApprover; onChange?: (mustSign: boolean) => void; disabled?: boolean }) {
  if (row.signature) {
    return (
      <div className="mt-1.5 flex items-center gap-2 rounded border border-brand-200 bg-brand-50 px-2 py-1" title="Signed: this can no longer be changed">
        <img src={row.signature} alt={`Signature of ${row.approver_name}`} className="h-8 min-w-0 max-w-[140px] object-contain" />
        <span className="ml-auto inline-flex shrink-0 items-center gap-1 text-xs text-brand-700"><ShieldCheck className="h-3.5 w-3.5" /> Signed</span>
      </div>
    );
  }
  if (onChange) {
    const on = !!row.sign_required;
    return <div className="mt-1.5"><SignToggle on={on} label={`${row.approver_name} must sign`} text={on ? "Must sign" : "Ask to sign"} disabled={disabled} onChange={onChange} /></div>;
  }
  if (!row.sign_required) return null;
  return <span className="mt-1.5 inline-flex items-center gap-1 text-xs text-brand-600"><PenLine className="h-3 w-3" /> Must sign</span>;
}
