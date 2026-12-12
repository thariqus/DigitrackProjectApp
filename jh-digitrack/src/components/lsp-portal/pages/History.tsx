import { useMemo, useState } from "react";
import { useNavigate } from "react-router";
import { CalendarPlus, Copy, Download, Eye, FileSpreadsheet, Mail, MoreVertical, Plus, Search } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

import { lspApi, notifyError } from "../api";
import { LSP_BASE_PATH } from "../constants";
import { exportLspFamily } from "../export";
import { useLspStore } from "../store";
import { canExport, canSendToDistributor, formatDate, isMidMonth, lspOpenPath, nextMonth, planningMonths } from "../utils";
import { DistributorCell, EmptyRow, FieldSelect, Notice, PageHeader, SectionCard, StatusBadge, TypeBadge, headClass } from "../components/shared";
import type { LspSummary } from "../types";

const ALL = "All";

function DuplicateDialog({ source, onClose }: { source: LspSummary; onClose: () => void }) {
  const navigate = useNavigate();
  const { context, createLsp } = useLspStore();
  const months = useMemo(() => {
    const list = planningMonths();
    const next = nextMonth(source.monthDate);
    return list.some((m) => m.value === next.value) ? list : [next, ...list];
  }, [source.monthDate]);
  const [fields, setFields] = useState({ month: nextMonth(source.monthDate).label, country: source.country, brand: source.brand });
  const [busy, setBusy] = useState(false);

  const confirm = async () => {
    const monthDate = months.find((m) => m.label === fields.month)?.value ?? "";
    setBusy(true);
    try {
      const name = await createLsp({ monthDate, country: fields.country, brand: fields.brand }, source.id);
      onClose();
      toast.success(`LSP duplicated as new draft ${name}.`);
      navigate(`${LSP_BASE_PATH}/lsp/${name}/trade`);
    } catch (error) {
      notifyError(error, "The LSP could not be duplicated.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Duplicate LSP</DialogTitle>
          <DialogDescription>Create a new draft LSP using this record as the template.</DialogDescription>
        </DialogHeader>

        <dl className="grid grid-cols-[110px_1fr] gap-y-1 rounded-lg border bg-gray-50 p-3 text-sm">
          <dt className="font-medium text-gray-600">Source</dt>
          <dd>{source.month} · {source.country} · {source.brand}</dd>
          <dt className="font-medium text-gray-600">Status</dt>
          <dd><StatusBadge status={source.status} /></dd>
        </dl>

        <div className="grid gap-4 sm:grid-cols-3">
          <FieldSelect label="New month *" value={fields.month} options={months.map((m) => m.label)} onChange={(month) => setFields((f) => ({ ...f, month }))} />
          <FieldSelect label="Region *" value={fields.country} options={context.countries} onChange={(country) => setFields((f) => ({ ...f, country }))} />
          <FieldSelect label="Brand *" value={fields.brand} options={context.brands} onChange={(brand) => setFields((f) => ({ ...f, brand }))} />
        </div>

        <Notice>
          Trade expense, display and incentive details are copied into a <b>new draft LSP</b>. The source record stays unchanged.
        </Notice>

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button disabled={busy} onClick={confirm}>{busy ? "Duplicating..." : "Duplicate & edit"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export default function LspHistory() {
  const navigate = useNavigate();
  const { lsps, role, context, createMidMonth, refresh } = useLspStore();
  const [filters, setFilters] = useState({ month: ALL, country: ALL, brand: ALL, status: ALL });
  const [search, setSearch] = useState("");
  const [duplicating, setDuplicating] = useState<LspSummary | null>(null);
  // Months that have LSPs, newest first
  const months = useMemo(
    () => [...new Map([...lsps].sort((a, b) => b.monthDate.localeCompare(a.monthDate)).map((x) => [x.month, x.month])).values()],
    [lsps]
  );

  const setFilter = (key: keyof typeof filters) => (value: string) => setFilters((f) => ({ ...f, [key]: value }));
  const matches = (filter: string, value: string) => filter === ALL || filter === value;
  const q = search.toLowerCase();

  const rows = lsps
    .filter(
      (x) =>
        matches(filters.month, x.month) &&
        matches(filters.country, x.country) &&
        matches(filters.brand, x.brand) &&
        matches(filters.status, x.status) &&
        `${x.month} ${x.country} ${x.brand} ${x.status} ${x.createdBy}`.toLowerCase().includes(q)
    )
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  const onMidMonth = async (summary: LspSummary) => {
    try {
      const name = await createMidMonth(summary.id);
      toast.success(`Mid-Month Addition ${name} created.`);
      navigate(`${LSP_BASE_PATH}/lsp/${name}/trade`);
    } catch (error) {
      notifyError(error, "The Mid-Month Addition could not be created.");
    }
  };

  const onExport = async (summary: LspSummary) => {
    try {
      await exportLspFamily(await lspApi.getLsp(summary.id));
      toast.success("Excel workbook downloaded.");
    } catch (err) {
      console.error(err);
      notifyError(err, "Excel export failed.");
    }
  };

  const onSendToDistributor = async (summary: LspSummary) => {
    try {
      toast.success((await lspApi.sendToDistributor(summary.id)).message);
      await refresh();
    } catch (error) {
      notifyError(error, "The email could not be sent.");
    }
  };

  return (
    <div>
      <PageHeader
        title="LSP History"
        description={
          role === "Support"
            ? "Every LSP of every region, read-only. Approved LSPs can be exported to Excel."
            : "Every LSP in one place. View, duplicate and export without changing the approved original."
        }
        actions={
          role === "Brand Manager" && (
            <Button onClick={() => navigate(`${LSP_BASE_PATH}/new`)}>
              <Plus /> New LSP
            </Button>
          )
        }
      />

      <SectionCard>
        <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <FieldSelect label="Month" value={filters.month} options={[ALL, ...months]} onChange={setFilter("month")} />
          <FieldSelect label="Region" value={filters.country} options={[ALL, ...context.countries]} onChange={setFilter("country")} />
          <FieldSelect label="Brand" value={filters.brand} options={[ALL, ...context.brands]} onChange={setFilter("brand")} />
          <FieldSelect label="Status" value={filters.status} options={[ALL, ...context.statuses]} onChange={setFilter("status")} />
          <label className="flex flex-col gap-1.5">
            <span className="text-xs font-medium text-gray-600">Search</span>
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Month, country, brand..." className="bg-white pl-8" />
            </div>
          </label>
        </div>

        <Table>
          <TableHeader>
            <TableRow>
              {["Month", "Region", "Brand", "Type", "Status", "Created By", "Created", "Approved By", "Approved", "Distributor", ""].map((h) => (
                <TableHead key={h} className={headClass}>{h}</TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.length ? (
              rows.map((x) => (
                <TableRow key={x.id}>
                  <TableCell>{x.month}</TableCell>
                  <TableCell>{x.country}</TableCell>
                  <TableCell>{x.brand}</TableCell>
                  <TableCell>
                    {isMidMonth(x) ? (
                      <span className="flex items-center gap-1.5 text-xs" title={`Added to ${x.parentId}`}>
                        <TypeBadge type={x.type} /> {x.parentId}
                      </span>
                    ) : (
                      <span className="text-xs text-muted-foreground">Beginning of Month</span>
                    )}
                  </TableCell>
                  <TableCell><StatusBadge status={x.status} /></TableCell>
                  <TableCell>{x.createdBy}</TableCell>
                  <TableCell>{formatDate(x.createdAt)}</TableCell>
                  <TableCell>{x.approvedBy || "-"}</TableCell>
                  <TableCell>{formatDate(x.approvedAt)}</TableCell>
                  <TableCell><DistributorCell lsp={x} /></TableCell>
                  <TableCell className="text-right">
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="ghost" size="icon" className="h-8 w-8" aria-label="Actions">
                          <MoreVertical />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem onClick={() => navigate(lspOpenPath(x, role))}>
                          <Eye /> View LSP
                        </DropdownMenuItem>
                        {role === "Brand Manager" && (
                          <DropdownMenuItem onClick={() => setDuplicating(x)}>
                            <Copy /> Duplicate LSP
                          </DropdownMenuItem>
                        )}
                        {role === "Brand Manager" && !isMidMonth(x) && x.status === "Approved" && (
                          <DropdownMenuItem onClick={() => onMidMonth(x)}>
                            <CalendarPlus /> Add Mid-Month Promotions
                          </DropdownMenuItem>
                        )}
                        {canExport(x, role) && (
                          <DropdownMenuItem onClick={() => onExport(x)}>
                            <FileSpreadsheet /> Export to Excel
                          </DropdownMenuItem>
                        )}
                        {canSendToDistributor(x) && (
                          <DropdownMenuItem onClick={() => lspApi.downloadDistributorExcel(x.id)}>
                            <Download /> Distributor Excel
                          </DropdownMenuItem>
                        )}
                        {canSendToDistributor(x) && x.distributor.hasEmail && (
                          <DropdownMenuItem onClick={() => onSendToDistributor(x)}>
                            <Mail /> {x.distributor.lastMail ? "Send to distributor again" : "Send to distributor"}
                          </DropdownMenuItem>
                        )}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </TableCell>
                </TableRow>
              ))
            ) : (
              <EmptyRow colSpan={11}>No LSPs match the selected filters.</EmptyRow>
            )}
          </TableBody>
        </Table>
      </SectionCard>

      {duplicating && <DuplicateDialog source={duplicating} onClose={() => setDuplicating(null)} />}
    </div>
  );
}
