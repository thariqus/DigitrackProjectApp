import { useState, type ComponentProps, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

import { buildDisplaySummary, fmt, pct, tradeOverview } from "../utils";
import type { DisplayOutlet, IncentiveSummaryRow, Lsp, LspStatus } from "../types";

const STATUS_STYLES: Record<LspStatus, string> = {
  Draft: "bg-slate-100 text-slate-700 border-slate-200",
  Submitted: "bg-amber-50 text-amber-700 border-amber-200",
  "Returned for Revision": "bg-red-50 text-red-700 border-red-200",
  Approved: "bg-emerald-50 text-emerald-700 border-emerald-200",
  Cancelled: "bg-gray-100 text-gray-500 border-gray-200",
};

export function StatusBadge({ status }: { status: LspStatus }) {
  return (
    <span className={cn("inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap", STATUS_STYLES[status])}>
      {status}
    </span>
  );
}

export function PageHeader({ title, description, actions }: { title: string; description?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
      <div>
        <h2 className="text-lg font-semibold text-gray-900">{title}</h2>
        {description && <p className="mt-0.5 max-w-3xl text-sm text-muted-foreground">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function SectionCard({ title, actions, children, className }: { title?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cn("rounded-xl border border-[#dce5e7] bg-white shadow-sm", className)}>
      {(title || actions) && (
        <div className="flex items-center justify-between gap-3 border-b border-[#dce5e7] px-4 py-3">
          <h3 className="text-sm font-semibold text-gray-900">{title}</h3>
          {actions}
        </div>
      )}
      <div className="p-4">{children}</div>
    </section>
  );
}

export function Notice({ children, tone = "info" }: { children: ReactNode; tone?: "info" | "warning" }) {
  return (
    <div className={cn("rounded-lg border px-3 py-2 text-sm", tone === "warning" ? "border-red-200 bg-red-50 text-red-800" : "border-primary/20 bg-primary/5 text-gray-700")}>
      {children}
    </div>
  );
}

/** Labelled dropdown for forms and filters. */
export function FieldSelect({ label, value, options, onChange }: { label: string; value: string; options: readonly string[]; onChange: (value: string) => void }) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="text-xs font-medium text-gray-600">{label}</span>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger className="w-full bg-white">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {options.map((o) => (
            <SelectItem key={o} value={o}>
              {o}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </label>
  );
}

/** Compact input used inside editable grid cells. */
export function CellInput({ className, numeric, ...props }: ComponentProps<"input"> & { numeric?: boolean }) {
  return (
    <Input
      {...props}
      type={numeric ? "number" : props.type ?? "text"}
      step={numeric ? "0.01" : undefined}
      className={cn("h-8 min-w-24 bg-white px-2 text-xs md:text-xs read-only:bg-gray-50 read-only:text-gray-600", numeric && "min-w-20 [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none", className)}
    />
  );
}

/** Native select keeps dense editable grids light compared to a portal-based dropdown. */
export function CellSelect({ value, options, onChange, disabled, allowEmpty = true }: { value: string; options: readonly string[]; onChange: (value: string) => void; disabled?: boolean; allowEmpty?: boolean }) {
  return (
    <select
      value={value}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value)}
      className="h-8 min-w-28 rounded-md border border-input bg-white px-2 text-xs shadow-xs outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:bg-gray-50 disabled:text-gray-600"
    >
      {allowEmpty && <option value="" />}
      {options.map((o) => (
        <option key={o} value={o}>
          {o}
        </option>
      ))}
    </select>
  );
}

export function EmptyRow({ colSpan, children }: { colSpan: number; children: ReactNode }) {
  return (
    <TableRow>
      <TableCell colSpan={colSpan} className="py-8 text-center text-sm text-muted-foreground">
        {children}
      </TableCell>
    </TableRow>
  );
}

export const headClass = "bg-[#eef3f4] text-xs font-semibold text-gray-600 whitespace-nowrap";
export const numClass = "text-right tabular-nums";

/** Excel-style grid lines for the editable tables, as in the original LSP sheets. */
export const gridClass =
  "border-separate border-spacing-0 [&_td]:border-r [&_td]:border-b [&_td]:border-[#dce5e7] [&_th]:border-r [&_th]:border-b [&_th]:border-[#dce5e7] [&_tr>*:first-child]:border-l [&_thead_th]:border-t";

export function TradeOverviewTable({ lsp }: { lsp: Lsp }) {
  return (
    <Table className={gridClass}>
      <TableHeader>
        <TableRow>
          {["Expense Type", "Rows", "Total Spend", "Sales Expected", "% to Sales"].map((h) => (
            <TableHead key={h} className={headClass}>{h}</TableHead>
          ))}
        </TableRow>
      </TableHeader>
      <TableBody>
        {tradeOverview(lsp).map((r) => (
          <TableRow key={r.type}>
            <TableCell>{r.label}</TableCell>
            <TableCell className="tabular-nums">{r.rows}</TableCell>
            <TableCell className="tabular-nums">{fmt(r.spend)}</TableCell>
            <TableCell className="tabular-nums">{fmt(r.sales)}</TableCell>
            <TableCell className="tabular-nums">{fmt(r.pct)}%</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

export function DisplaySummaryTable({ outlets }: { outlets: DisplayOutlet[] }) {
  const rows = buildDisplaySummary(outlets);
  const headers = ["Channel", "Remark", "No. of Ols", "Display Amount", "Sales Projection", "Exp. ROI", "Actual Sales", "Actual ROI"];
  return (
    <Table className={gridClass}>
      <TableHeader>
        <TableRow>
          {headers.map((h) => (
            <TableHead key={h} className={headClass}>{h}</TableHead>
          ))}
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.length ? (
          rows.map((r) => (
            <TableRow key={`${r.channel}|${r.remark}`}>
              <TableCell>{r.channel}</TableCell>
              <TableCell>{r.remark}</TableCell>
              <TableCell className="tabular-nums">{r.outlets}</TableCell>
              <TableCell className="tabular-nums">{fmt(r.displayAmount)}</TableCell>
              <TableCell className="tabular-nums">{fmt(r.salesProjection)}</TableCell>
              <TableCell className="tabular-nums">{fmt(r.expectedRoi)}</TableCell>
              <TableCell className="tabular-nums">{fmt(r.actualSales)}</TableCell>
              <TableCell className="tabular-nums">{fmt(r.actualRoi)}</TableCell>
            </TableRow>
          ))
        ) : (
          <EmptyRow colSpan={headers.length}>No display activity selected.</EmptyRow>
        )}
      </TableBody>
    </Table>
  );
}

export function IncentiveSummaryReadOnly({ rows }: { rows: IncentiveSummaryRow[] }) {
  const headers = ["No. of Customer", "Planned Sale", "Incentive Type", "Value", "% to Sale"];
  return (
    <Table className={gridClass}>
      <TableHeader>
        <TableRow>
          {headers.map((h) => (
            <TableHead key={h} className={headClass}>{h}</TableHead>
          ))}
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.length ? (
          rows.map((r, i) => (
            <TableRow key={i}>
              <TableCell className="tabular-nums">{fmt(r.customerCount)}</TableCell>
              <TableCell className="tabular-nums">{fmt(r.plannedSale)}</TableCell>
              <TableCell>{r.incentiveType}</TableCell>
              <TableCell className="tabular-nums">{fmt(r.value)}</TableCell>
              <TableCell className="tabular-nums">{fmt(pct(r.value, r.plannedSale))}%</TableCell>
            </TableRow>
          ))
        ) : (
          <EmptyRow colSpan={headers.length}>No incentive data.</EmptyRow>
        )}
      </TableBody>
    </Table>
  );
}

/** Collapsible section used on the summary and approval screens. */
export function Accordion({ title, defaultOpen, children }: { title: string; defaultOpen?: boolean; children: ReactNode }) {
  return (
    <details open={defaultOpen} className="group mt-3 overflow-hidden rounded-xl border border-[#dce5e7] bg-white shadow-sm">
      <summary className="cursor-pointer list-none bg-[#eef3f4] px-4 py-3 text-sm font-semibold text-gray-800 marker:hidden">
        <span className="mr-2 inline-block transition-transform group-open:rotate-90">›</span>
        {title}
      </summary>
      <div className="p-4">{children}</div>
    </details>
  );
}

/** Asks for a required comment before a flow action (Cancel LSP). */
export function CommentDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  confirmLabel: string;
  onConfirm: (comment: string) => Promise<void>;
}) {
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);

  return (
    <Dialog open={open} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <Textarea value={comment} onChange={(e) => setComment(e.target.value)} placeholder="Reason (required)" className="min-h-24" />
        <DialogFooter>
          <Button variant="outline" disabled={busy} onClick={() => onOpenChange(false)}>Back</Button>
          <Button
            variant="destructive"
            disabled={busy || !comment.trim()}
            onClick={async () => {
              setBusy(true);
              try {
                await onConfirm(comment.trim());
              } finally {
                setBusy(false);
              }
            }}
          >
            {confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
