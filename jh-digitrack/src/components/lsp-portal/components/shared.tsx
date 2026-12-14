import { useState, type ComponentProps, type ReactNode } from "react";

import { Check, ChevronsUpDown, Download, Mail } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

import { lspApi, notifyError } from "../api";
import { useLspStore } from "../store";
import { buildDisplaySummary, displaySummaryTotal, distributorStatus, fmt, pct, tradeOverview } from "../utils";
import type { DisplayOutlet, IncentiveSummaryRow, Lsp, LspDistributor, LspStatus, LspSummary, LspType } from "../types";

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

/** "Mid-Month" marker for Mid-Month Additions (Beginning of Month LSPs show nothing). */
export function TypeBadge({ type }: { type: LspType }) {
  if (type !== "Mid-Month Addition") return null;
  return (
    <span className="inline-flex items-center rounded-full border border-sky-200 bg-sky-50 px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap text-sky-700">
      Mid-Month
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

/** Options a cell dropdown lists at a time; the search narrows the rest. */
const SELECT_LIMIT = 50;

/**
 * Searchable cell dropdown, opening below the cell. The options render only while it is open, so grids with thousands of
 * customers stay light, and the search finds a customer without scrolling the whole list.
 */
export function CellSelect({ value, options, onChange, disabled, allowEmpty = true }: { value: string; options: readonly string[]; onChange: (value: string) => void; disabled?: boolean; allowEmpty?: boolean }) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const q = search.trim().toLowerCase();
  const matches = open ? (q ? options.filter((o) => o.toLowerCase().includes(q)) : options) : [];

  const choose = (next: string) => {
    if (next !== value) onChange(next);
    setOpen(false);
  };

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        setSearch("");
      }}
    >
      <PopoverTrigger asChild>
        <button
          type="button"
          disabled={disabled}
          title={value}
          className="flex h-8 w-full min-w-28 max-w-56 items-center justify-between gap-1 rounded-md border border-input bg-white px-2 text-left text-xs shadow-xs outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:bg-gray-50 disabled:text-gray-600"
        >
          <span className="truncate">{value}</span>
          {!disabled && <ChevronsUpDown className="h-3.5 w-3.5 shrink-0 opacity-50" />}
        </button>
      </PopoverTrigger>
      {/* Always opens below the cell; the list shrinks to the space left under it */}
      <PopoverContent
        side="bottom"
        align="start"
        avoidCollisions={false}
        className="flex max-h-(--radix-popover-content-available-height) w-auto min-w-(--radix-popover-trigger-width) max-w-96 flex-col p-0"
      >
        <Command shouldFilter={false} className="min-h-0">
          <CommandInput value={search} onValueChange={setSearch} placeholder="Search..." className="h-9 text-xs" />
          <CommandList className="min-h-0">
            <CommandEmpty className="py-4 text-center text-xs text-muted-foreground">No matches.</CommandEmpty>
            <CommandGroup>
              {allowEmpty && value && !q && (
                <CommandItem value="__clear__" onSelect={() => choose("")} className="text-xs text-muted-foreground">
                  Clear
                </CommandItem>
              )}
              {matches.slice(0, SELECT_LIMIT).map((o) => (
                <CommandItem key={o} value={o} onSelect={() => choose(o)} className="text-xs">
                  <Check className={cn("h-3.5 w-3.5", o === value ? "opacity-100" : "opacity-0")} />
                  {o}
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
          {matches.length > SELECT_LIMIT && (
            <p className="border-t px-3 py-1.5 text-[11px] text-muted-foreground">
              Showing {SELECT_LIMIT} of {matches.length.toLocaleString()}. Type to narrow.
            </p>
          )}
        </Command>
      </PopoverContent>
    </Popover>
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
  const headers = ["Channel", "Display Type", "No. of Outlets", "Display Amount", "Sales Projection", "Expense %"];
  const total = displaySummaryTotal(rows);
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
              <TableCell className="tabular-nums">{fmt(r.expensePct)}%</TableCell>
            </TableRow>
          ))
        ) : (
          <EmptyRow colSpan={headers.length}>No display activity selected.</EmptyRow>
        )}
        {rows.length > 0 && (
          <TableRow className="bg-[#eef3f4]/60 font-semibold">
            <TableCell colSpan={2}>Total</TableCell>
            <TableCell className="tabular-nums">{total.outlets}</TableCell>
            <TableCell className="tabular-nums">{fmt(total.displayAmount)}</TableCell>
            <TableCell className="tabular-nums">{fmt(total.salesProjection)}</TableCell>
            <TableCell className="tabular-nums">{fmt(total.expensePct)}%</TableCell>
          </TableRow>
        )}
      </TableBody>
    </Table>
  );
}

export function IncentiveSummaryReadOnly({ rows }: { rows: IncentiveSummaryRow[] }) {
  const headers = ["Incentive Type", "No. of Names", "Planned Sale", "Value", "% to Sale", "Remarks"];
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
              <TableCell>{r.incentiveType}</TableCell>
              <TableCell className="tabular-nums">{r.nameCount}</TableCell>
              <TableCell className="tabular-nums">{fmt(r.plannedSale)}</TableCell>
              <TableCell className="tabular-nums">{fmt(r.value)}</TableCell>
              <TableCell className="tabular-nums">{fmt(pct(r.value, r.plannedSale))}%</TableCell>
              <TableCell>{r.remarks || "-"}</TableCell>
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

// ---------------------------------------------------------------- distributor

/** Distributor of an LSP with the state of its email, for lists. */
export function DistributorCell({ lsp }: { lsp: LspSummary }) {
  const status = distributorStatus(lsp);
  return (
    <div className="flex flex-col">
      <span>{lsp.distributor.name ?? "-"}</span>
      {status.text && <span className={cn("text-[11px]", status.warn ? "text-red-600" : "text-muted-foreground")}>{status.text}</span>}
    </div>
  );
}

/**
 * The distributor of an approved LSP: its email state, the distributor Excel (no internal costs) and sending it
 * again, e.g. once LSP Support has added the distributor's email address.
 */
export function DistributorCard({ lsp }: { lsp: LspSummary }) {
  const { refresh } = useLspStore();
  const [distributor, setDistributor] = useState<LspDistributor>(lsp.distributor);
  const [sending, setSending] = useState(false);
  const current = { ...lsp, distributor };
  const status = distributorStatus(current);

  const send = async () => {
    setSending(true);
    try {
      const res = await lspApi.sendToDistributor(lsp.id);
      setDistributor(res.distributor);
      toast.success(res.message);
      void refresh(); // History and the other lists show the new email state
    } catch (error) {
      notifyError(error, "The email could not be sent.");
    } finally {
      setSending(false);
    }
  };

  return (
    <SectionCard
      title="Distributor"
      actions={
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={() => lspApi.downloadDistributorExcel(lsp.id)}>
            <Download /> Distributor Excel
          </Button>
          {distributor.name && (
            <Button size="sm" disabled={sending || !distributor.hasEmail} onClick={send}>
              <Mail /> {sending ? "Sending..." : distributor.lastMail ? "Send again" : "Send to distributor"}
            </Button>
          )}
        </div>
      }
    >
      <div className="flex flex-wrap items-center gap-x-6 gap-y-1 text-sm">
        <span className="font-medium">{distributor.name ?? "No distributor mapped"}</span>
        {status.text && distributor.name && <span className={status.warn ? "text-red-600" : "text-muted-foreground"}>{status.text}</span>}
        {distributor.lastMail && <span className="text-muted-foreground">To: {distributor.lastMail.to}</span>}
      </div>
      {!distributor.name && (
        <p className="mt-2 text-xs text-muted-foreground">
          LSP Support maps the distributor of {lsp.country} / {lsp.brand} in the LSP Distributor master; then send it from here.
        </p>
      )}
      {distributor.name && !distributor.hasEmail && (
        <p className="mt-2 text-xs text-muted-foreground">
          {distributor.name} has no email address yet. LSP Support adds it in the LSP Distributor master; then send it from here.
        </p>
      )}
    </SectionCard>
  );
}
