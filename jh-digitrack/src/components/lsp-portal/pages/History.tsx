import { useState } from "react";
import { useNavigate } from "react-router";
import { Copy, Eye, FileSpreadsheet, MoreVertical, Plus, Search } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

import { BRANDS, COUNTRIES, LSP_BASE_PATH, MONTHS, STATUSES } from "../constants";
import { exportLspToExcel } from "../export";
import { useLspStore } from "../store";
import { formatDate, lspOpenPath } from "../utils";
import { EmptyRow, FieldSelect, Notice, PageHeader, SectionCard, StatusBadge, headClass } from "../components/shared";
import type { Lsp } from "../types";

const ALL = "All";

function DuplicateDialog({ source, onClose }: { source: Lsp; onClose: () => void }) {
  const navigate = useNavigate();
  const { duplicateLsp } = useLspStore();
  const nextMonth = MONTHS[Math.min(MONTHS.indexOf(source.month) + 1, MONTHS.length - 1)] ?? MONTHS[0];
  const [fields, setFields] = useState({ month: nextMonth, country: source.country, brand: source.brand });

  const confirm = () => {
    const copy = duplicateLsp(source, fields);
    onClose();
    toast.success("LSP duplicated as a new draft.");
    navigate(`${LSP_BASE_PATH}/lsp/${copy.id}/trade`);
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
          <FieldSelect label="New month *" value={fields.month} options={MONTHS} onChange={(month) => setFields((f) => ({ ...f, month }))} />
          <FieldSelect label="Country *" value={fields.country} options={COUNTRIES} onChange={(country) => setFields((f) => ({ ...f, country }))} />
          <FieldSelect label="Brand *" value={fields.brand} options={BRANDS} onChange={(brand) => setFields((f) => ({ ...f, brand }))} />
        </div>

        <Notice>
          Trade expense, display and incentive details are copied into a <b>new draft LSP</b>. The source record stays unchanged.
        </Notice>

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={confirm}>Duplicate & edit</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export default function LspHistory() {
  const navigate = useNavigate();
  const { lsps, role } = useLspStore();
  const [filters, setFilters] = useState({ month: ALL, country: ALL, brand: ALL, status: ALL });
  const [search, setSearch] = useState("");
  const [duplicating, setDuplicating] = useState<Lsp | null>(null);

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

  const onExport = (lsp: Lsp) => {
    try {
      exportLspToExcel(lsp);
      toast.success("Excel workbook downloaded.");
    } catch (err) {
      console.error(err);
      toast.error("Excel export failed.");
    }
  };

  return (
    <div>
      <PageHeader
        title="LSP History"
        description="Every LSP in one place. View, duplicate and export without changing the approved original."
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
          <FieldSelect label="Month" value={filters.month} options={[ALL, ...MONTHS]} onChange={setFilter("month")} />
          <FieldSelect label="Country" value={filters.country} options={[ALL, ...COUNTRIES]} onChange={setFilter("country")} />
          <FieldSelect label="Brand" value={filters.brand} options={[ALL, ...BRANDS]} onChange={setFilter("brand")} />
          <FieldSelect label="Status" value={filters.status} options={[ALL, ...STATUSES]} onChange={setFilter("status")} />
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
              {["Month", "Country", "Brand", "Status", "Created By", "Created", "Approved By", "Approved", ""].map((h) => (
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
                  <TableCell><StatusBadge status={x.status} /></TableCell>
                  <TableCell>{x.createdBy}</TableCell>
                  <TableCell>{formatDate(x.createdAt)}</TableCell>
                  <TableCell>{x.approvedBy || "-"}</TableCell>
                  <TableCell>{formatDate(x.approvedAt)}</TableCell>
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
                        <DropdownMenuItem onClick={() => onExport(x)}>
                          <FileSpreadsheet /> Export to Excel
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </TableCell>
                </TableRow>
              ))
            ) : (
              <EmptyRow colSpan={9}>No LSPs match the selected filters.</EmptyRow>
            )}
          </TableBody>
        </Table>
      </SectionCard>

      {duplicating && <DuplicateDialog source={duplicating} onClose={() => setDuplicating(null)} />}
    </div>
  );
}
