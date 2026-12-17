import { useState } from "react";
import { GitBranch, GripVertical, Loader2, Lock, Network, PenLine, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import { fetchReportingLine, useHierarchyOrder } from "@/hooks/adhoc";
import { errorMessage } from "@/utils/server-message";

import { ApproverSelect } from "./ApproverSelect";
import { rankLabel } from "./shared";

export interface PickedApprover {
  employee: string;
  full_name: string;
  /** Must sign the request and its PDF attachments to approve. */
  sign?: boolean;
}

interface ApproverChainEditorProps {
  value: PickedApprover[];
  onChange: (next: PickedApprover[]) => void;
  sortByHierarchy: boolean;
  onSortByHierarchyChange: (next: boolean) => void;
  /** Approvers who already acted (on a resubmit); they cannot be removed. */
  locked?: string[];
  /** Signing needs a file to sign; without one, approvers can only be un-marked. */
  canAskToSign?: boolean;
}

/**
 * The approval levels of a new or resubmitted request. The user orders them by hand, or turns
 * on "Sort by hierarchy" to let the reporting chain decide (most junior first, most senior last).
 */
export function ApproverChainEditor({ value, onChange, sortByHierarchy, onSortByHierarchyChange, locked = [], canAskToSign = false }: ApproverChainEditorProps) {
  const [loadingLine, setLoadingLine] = useState(false);
  const [dragFrom, setDragFrom] = useState<number | null>(null);
  /** Where the dragged row would land: before row i, or rows.length for the end. */
  const [dropAt, setDropAt] = useState<number | null>(null);
  const codes = value.map((a) => a.employee);
  const { data: ordered, isFetching } = useHierarchyOrder(codes, sortByHierarchy);

  // With hierarchy on, show the server's order; it is the order the request will be saved in.
  const rows = sortByHierarchy && ordered?.length === value.length
    ? ordered.map((o) => ({ employee: o.employee, full_name: o.full_name, rank: o.rank, reportsTo: o.reports_to }))
    : value.map((a) => ({ ...a, rank: undefined, reportsTo: [] as string[] }));

  const canReorder = !sortByHierarchy && value.length > 1;
  const signs = new Set(value.filter((a) => a.sign).map((a) => a.employee));
  const setSign = (employees: string[], sign: boolean) =>
    onChange(value.map((a) => (employees.includes(a.employee) ? { ...a, sign } : a)));

  /** Move the row at `from` so it lands before position `to` (to = length puts it last). */
  const reorder = (from: number, to: number) => {
    if (to === from || to === from + 1) return;
    const next = [...value];
    const [item] = next.splice(from, 1);
    next.splice(to > from ? to - 1 : to, 0, item);
    onChange(next);
  };

  const endDrag = () => {
    setDragFrom(null);
    setDropAt(null);
  };

  const dragProps = (index: number) => canReorder ? {
    draggable: true,
    onDragStart: (e: React.DragEvent) => {
      setDragFrom(index);
      e.dataTransfer.effectAllowed = "move";
      e.dataTransfer.setData("text/plain", value[index].employee); // Firefox needs data to start a drag
    },
    onDragOver: (e: React.DragEvent<HTMLLIElement>) => {
      if (dragFrom === null) return;
      e.preventDefault();
      const box = e.currentTarget.getBoundingClientRect();
      setDropAt(e.clientY < box.top + box.height / 2 ? index : index + 1);
    },
    onDrop: (e: React.DragEvent) => {
      e.preventDefault();
      if (dragFrom !== null && dropAt !== null) reorder(dragFrom, dropAt);
      endDrag();
    },
    onDragEnd: endDrag,
  } : {};

  /** Keyboard alternative to dragging: arrow keys on the grip handle. */
  const onHandleKey = (e: React.KeyboardEvent, index: number) => {
    if (e.key === "ArrowUp" && index > 0) reorder(index, index - 1);
    else if (e.key === "ArrowDown" && index < value.length - 1) reorder(index, index + 2);
    else return;
    e.preventDefault();
  };

  const addReportingLine = async () => {
    setLoadingLine(true);
    try {
      const line = await fetchReportingLine();
      const fresh = line.filter((m) => !codes.includes(m.employee));
      if (!line.length) toast.info("No reporting manager is set for you in HRMS.");
      else if (!fresh.length) toast.info("Your reporting line is already in the list.");
      onChange([...value, ...fresh]);
    } catch (error) {
      toast.error(errorMessage(error, "Could not load your reporting line."));
    } finally {
      setLoadingLine(false);
    }
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      <div className="shrink-0">
        <ApproverSelect value={value} onChange={onChange} locked={locked} />
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-2">
        <Button type="button" variant="outline" size="sm" onClick={addReportingLine} disabled={loadingLine}>
          {loadingLine ? <Loader2 className="h-4 w-4 animate-spin" /> : <GitBranch className="h-4 w-4" />}
          My reporting line
        </Button>
        <label className="ml-auto flex items-center gap-2 text-sm">
          <Network className="h-4 w-4 text-muted-foreground" />
          Sort by hierarchy
          <Switch checked={sortByHierarchy} onCheckedChange={onSortByHierarchyChange} />
          {sortByHierarchy && isFetching && <Loader2 className="h-3 w-3 animate-spin text-muted-foreground" />}
        </label>
      </div>

      {rows.length > 0 && (
        <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 text-xs">
          <span className="font-medium">Must sign</span>
          {canAskToSign ? (
            <>
              <button type="button" className="text-[#972e26] hover:underline" onClick={() => setSign(codes, true)}>Select all</button>
              <button type="button" className="text-muted-foreground hover:underline" onClick={() => setSign(codes, false)}>Clear</button>
              <span className="text-muted-foreground">Approvers marked with the pen cannot approve without signing.</span>
            </>
          ) : (
            <span className="text-muted-foreground">Attach a file first to ask approvers to sign it.</span>
          )}
        </div>
      )}
      <div className="min-h-24 flex-1 overflow-y-auto rounded-md border">
        {rows.length === 0 ? (
          <p className="p-4 text-center text-sm text-muted-foreground">
            Add the people who must approve, in the order they should approve.
          </p>
        ) : (
          <ol className="divide-y">
            {rows.map((row, index) => (
              <li key={row.employee} {...dragProps(index)}
                className={cn(
                  "flex items-center gap-3 px-3 py-2",
                  canReorder && "cursor-grab active:cursor-grabbing",
                  dragFrom === index && "opacity-40",
                  dropAt === index && dragFrom !== null && "shadow-[inset_0_2px_0_#972e26]",
                  dropAt === rows.length && index === rows.length - 1 && dragFrom !== null && "shadow-[inset_0_-2px_0_#972e26]",
                )}>
                {canReorder && (
                  <button type="button" className="-ml-1 shrink-0 cursor-grab rounded text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-[#972e26]/40"
                    aria-label={`Reorder ${row.full_name}: drag, or use the arrow keys`} onKeyDown={(e) => onHandleKey(e, index)}>
                    <GripVertical className="h-4 w-4" />
                  </button>
                )}
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#972e26]/10 text-xs font-semibold text-[#972e26]">
                  {index + 1}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium">{row.full_name}</div>
                  <div className="truncate text-xs text-muted-foreground">
                    {row.employee}
                    {row.rank !== undefined && ` · ${rankLabel(row.rank)}`}
                    {row.reportsTo.length > 0 && ` · reports to ${row.reportsTo[0]}`}
                  </div>
                </div>
                <Button type="button" variant="outline" size="icon" aria-pressed={signs.has(row.employee)}
                  aria-label={`${row.full_name} must sign`}
                  disabled={!canAskToSign && !signs.has(row.employee)}
                  title={signs.has(row.employee) ? "Must sign to approve. Click to remove." : "Ask this approver to sign"}
                  onClick={() => setSign([row.employee], !signs.has(row.employee))}
                  className={cn("h-7 w-7", signs.has(row.employee) && "border-[#972e26] bg-[#972e26] text-white hover:bg-[#972e26]/90 hover:text-white")}>
                  <PenLine className="h-3.5 w-3.5" />
                </Button>
                {locked.includes(row.employee) ? (
                  <span className="flex h-7 w-7 items-center justify-center text-muted-foreground" title="Already acted on this request; cannot be removed">
                    <Lock className="h-4 w-4" />
                  </span>
                ) : (
                  <Button type="button" variant="ghost" size="icon" className="h-7 w-7" aria-label={`Remove ${row.full_name}`}
                    onClick={() => onChange(value.filter((a) => a.employee !== row.employee))}>
                    <Trash2 className="h-4 w-4" />
                  </Button>
                )}
              </li>
            ))}
          </ol>
        )}
      </div>
      {canReorder && <p className="shrink-0 text-xs text-muted-foreground">Drag a row to change the order.</p>}
      {sortByHierarchy && rows.some((r) => r.rank === null) && (
        <p className="shrink-0 text-xs text-amber-700">
          Approvers marked "Not in hierarchy" have no reporting line in HRMS; they are placed last.
        </p>
      )}
    </div>
  );
}
