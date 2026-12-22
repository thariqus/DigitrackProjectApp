import type { ReactNode } from "react";
import { Inbox } from "lucide-react";

import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import type { AdhocListRow } from "@/types/adhoc";

import { formatAmount, formatDate, progressLabel, StatusBadge } from "./shared";

export interface Column {
  key: string;
  label: string;
  className?: string;
  render: (row: AdhocListRow) => ReactNode;
}

interface RequestListProps {
  rows: AdhocListRow[];
  columns: Column[];
  loading: boolean;
  selected: string | null;
  onSelect: (name: string) => void;
  emptyText: string;
}

/** A request table: the subject column takes a quarter, the rest share the width; the body scrolls. */
export function RequestList({ rows, columns, loading, selected, onSelect, emptyText }: RequestListProps) {
  if (loading) return <Skeleton className="h-40 w-full" />;
  if (!rows.length) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-2 py-10 text-sm text-muted-foreground">
        <Inbox className="h-8 w-8" />
        {emptyText}
      </div>
    );
  }
  return (
    <div className="min-h-40 flex-1 overflow-auto">
      <table className="w-full min-w-[640px] table-fixed text-sm">
        <thead className="sticky top-0 z-10 bg-slate-50 text-left text-xs uppercase tracking-wide text-muted-foreground">
          <tr>
            {columns.map((c) => (
              <th key={c.key} className={cn("px-3 py-2 font-medium", c.className)}>{c.label}</th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y">
          {rows.map((row) => (
            <tr
              key={row.name}
              onClick={() => onSelect(row.name)}
              className={cn("cursor-pointer hover:bg-slate-50", selected === row.name && "bg-[#972e26]/5")}
            >
              {columns.map((c) => (
                <td key={c.key} className={cn("truncate px-3 py-2", c.className)}>{c.render(row)}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const subjectCell = (row: AdhocListRow) => (
  <div className="min-w-0">
    <div className="truncate font-medium">{row.subject}</div>
    <div className="truncate font-mono text-xs text-muted-foreground">{row.name}</div>
  </div>
);
const amountCell = (row: AdhocListRow) =>
  row.has_amount ? <span className="tabular-nums">{formatAmount(row.amount, row.currency)}</span> : <span className="text-muted-foreground">—</span>;

export const MY_REQUEST_COLUMNS: Column[] = [
  { key: "subject", label: "Request", className: "w-1/4", render: subjectCell },
  { key: "amount", label: "Amount", render: amountCell },
  { key: "progress", label: "Progress", render: (r) => progressLabel({ status: r.status, mode: r.approval_mode, current: r.current_level, approved: r.approved_levels, total: r.total_levels }) },
  { key: "status", label: "Status", render: (r) => <StatusBadge status={r.status} /> },
  { key: "requested_on", label: "Requested On", render: (r) => formatDate(r.requested_on) },
];

export const PARTICIPATION_COLUMNS: Column[] = [
  { key: "subject", label: "Request", className: "w-1/4", render: subjectCell },
  {
    key: "requester",
    label: "Requested By",
    render: (r) => (
      <div className="min-w-0">
        <div className="truncate">{r.requester_name}</div>
        <div className="truncate text-xs text-muted-foreground">{r.requester}</div>
      </div>
    ),
  },
  { key: "amount", label: "Amount", render: amountCell },
  {
    key: "my_level",
    label: "My Level",
    render: (r) => (
      <div className="min-w-0">
        <div>{r.approval_mode === "Parallel" ? "All together" : `Level ${r.my_level} of ${r.total_levels}`}</div>
        {r.on_behalf_of && <div className="truncate text-xs text-muted-foreground">for {r.on_behalf_of}</div>}
      </div>
    ),
  },
  { key: "my_status", label: "My Status", render: (r) => r.my_status && <StatusBadge status={r.my_status} /> },
  { key: "status", label: "Request Status", render: (r) => <StatusBadge status={r.status} /> },
  { key: "requested_on", label: "Requested On", render: (r) => formatDate(r.requested_on) },
];
