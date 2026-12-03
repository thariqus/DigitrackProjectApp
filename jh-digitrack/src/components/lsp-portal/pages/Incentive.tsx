import { useMemo, useRef, useState } from "react";
import { Paperclip, Plus, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

import { lspApi, notifyError } from "../api";
import { CUSTOMER_INCENTIVE_TYPES, SALES_TEAM } from "../constants";
import { useLspCustomers, useLspStore } from "../store";
import { buildIncentiveSummary, fmt, num, pct, round2, withSaved } from "../utils";
import { CellInput, CellSelect, EmptyRow, PageHeader, SectionCard, gridClass, headClass } from "../components/shared";
import { SaveDraftButton, StepFooter, useLspEditor } from "../components/editor";
import type { IncentiveDetailRow, IncentiveSummaryRow, LspCustomer } from "../types";

function DeleteButton({ onClick }: { onClick: () => void }) {
  return (
    <Button variant="ghost" size="icon" className="h-7 w-7 text-red-600 hover:bg-red-50 hover:text-red-700" title="Delete row" onClick={onClick}>
      <X />
    </Button>
  );
}

const fileName = (url: string) => decodeURIComponent(url.split("/").pop() ?? url);

/** Uploads the file to the LSP record (private) and keeps its URL in the row. */
function AttachmentCell({ lspId, value, editable, onChange }: { lspId: string; value: string; editable: boolean; onChange: (url: string) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);

  const upload = async (file: File | undefined) => {
    if (!file) return;
    setUploading(true);
    try {
      onChange(await lspApi.uploadAttachment(lspId, file));
    } catch (error) {
      notifyError(error, "The file could not be uploaded.");
    } finally {
      setUploading(false);
      if (input.current) input.current.value = "";
    }
  };

  return (
    <div className="flex min-w-40 items-center gap-1.5 text-xs">
      {value ? (
        <a href={value} target="_blank" rel="noreferrer" className="max-w-40 truncate text-primary underline" title={fileName(value)}>
          {fileName(value)}
        </a>
      ) : (
        !editable && <span className="text-muted-foreground">-</span>
      )}
      {editable && (
        <>
          <input ref={input} type="file" className="hidden" onChange={(e) => upload(e.target.files?.[0])} />
          <Button variant="outline" size="sm" className="h-7" disabled={uploading} onClick={() => input.current?.click()}>
            <Paperclip /> {uploading ? "Uploading..." : value ? "Replace" : "Attach"}
          </Button>
          {value && (
            <Button variant="ghost" size="icon" className="h-7 w-7" title="Remove attachment" onClick={() => onChange("")}>
              <X />
            </Button>
          )}
        </>
      )}
    </div>
  );
}

/** "Name (code)" labels of the LSP Customer master, for Distributor / No. of Customer names. */
const customerLabel = (c: Pick<LspCustomer, "code" | "name">) => (c.code && c.code !== "0" ? `${c.name} (${c.code})` : c.name);

export default function Incentive() {
  const { lsp, editable, update } = useLspEditor();
  const { context } = useLspStore();
  const { data: customers = [] } = useLspCustomers(lsp.country);
  const { details } = lsp.incentive;
  const summary = buildIncentiveSummary(details, lsp.incentive.summary, context.incentiveTypes);

  const byLabel = useMemo(() => new Map(customers.map((c) => [customerLabel(c), c])), [customers]);
  const customerOptions = useMemo(() => [...byLabel.keys()].sort(), [byLabel]);

  const setDetail = <K extends keyof IncentiveDetailRow>(i: number, key: K, value: IncentiveDetailRow[K]) =>
    update((d) => {
      const row = d.incentive.details[i];
      row[key] = value;
      if (key === "incentiveType") {
        row.customerCode = row.name = "";
        row.teamCount = "";
      }
      // Incentive and % fill each other; a new Sales Planned keeps the Incentive amount and recalculates the %
      const sales = num(row.salesPlanned);
      if (key === "pct") {
        if (sales && String(row.pct).trim() !== "") row.value = round2((sales * num(row.pct)) / 100);
      } else if (key === "value" || key === "salesPlanned") {
        if (sales && String(row.value).trim() !== "") row.pct = round2((num(row.value) / sales) * 100);
        else if (key === "value" && String(row.value).trim() === "") row.pct = "";
      }
    });

  const setCustomer = (i: number, label: string) =>
    update((d) => {
      const c = byLabel.get(label);
      d.incentive.details[i].customerCode = c?.code ?? "";
      d.incentive.details[i].name = c?.name ?? "";
    });

  /** Remarks / Attachment of a type's summary row (kept with the type, the rest is calculated). */
  const setSummary = (type: string, key: "remarks" | "attachment", value: string) =>
    update((d) => {
      let row = d.incentive.summary.find((r) => r.incentiveType === type);
      if (!row) {
        row = { incentiveType: type, nameCount: 0, plannedSale: 0, value: 0, remarks: "", attachment: "" } satisfies IncentiveSummaryRow;
        d.incentive.summary.push(row);
      }
      row[key] = value;
    });

  const total = summary.reduce(
    (t, r) => ({ names: t.names + r.nameCount, planned: t.planned + r.plannedSale, value: t.value + r.value }),
    { names: 0, planned: 0, value: 0 }
  );

  return (
    <div>
      <PageHeader
        title="Incentive"
        description="Enter the incentive details; the summary is calculated per incentive type."
        actions={<SaveDraftButton section="Incentive" />}
      />

      <SectionCard title="Incentive summary">
        <Table className={gridClass}>
          <TableHeader>
            <TableRow>
              {["Serial No.", "Incentive Type", "No. of Names", "Planned Sale", "Value", "% to Sale", "Remarks", "Attachment"].map((h) => (
                <TableHead key={h} className={headClass}>{h}</TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {summary.length ? (
              <>
                {summary.map((r, i) => (
                  <TableRow key={r.incentiveType || i}>
                    <TableCell className="text-xs text-muted-foreground">{i + 1}</TableCell>
                    <TableCell className="text-xs font-medium">{r.incentiveType || "-"}</TableCell>
                    <TableCell className="text-xs tabular-nums">{r.nameCount}</TableCell>
                    <TableCell className="text-xs tabular-nums">{fmt(r.plannedSale)}</TableCell>
                    <TableCell className="text-xs tabular-nums">{fmt(r.value)}</TableCell>
                    <TableCell className="text-xs font-medium tabular-nums">{fmt(pct(r.value, r.plannedSale))}%</TableCell>
                    <TableCell>
                      <CellInput value={r.remarks} className="min-w-48" readOnly={!editable} onChange={(e) => setSummary(r.incentiveType, "remarks", e.target.value)} />
                    </TableCell>
                    <TableCell>
                      <AttachmentCell lspId={lsp.id} value={r.attachment} editable={editable} onChange={(url) => setSummary(r.incentiveType, "attachment", url)} />
                    </TableCell>
                  </TableRow>
                ))}
                <TableRow className="bg-[#eef3f4]/60 font-semibold">
                  <TableCell />
                  <TableCell className="text-xs">Total</TableCell>
                  <TableCell className="text-xs tabular-nums">{total.names}</TableCell>
                  <TableCell className="text-xs tabular-nums">{fmt(total.planned)}</TableCell>
                  <TableCell className="text-xs tabular-nums">{fmt(total.value)}</TableCell>
                  <TableCell className="text-xs tabular-nums">{fmt(pct(total.value, total.planned))}%</TableCell>
                  <TableCell colSpan={2} />
                </TableRow>
              </>
            ) : (
              <EmptyRow colSpan={8}>Add incentive details below; the summary builds itself.</EmptyRow>
            )}
          </TableBody>
        </Table>
      </SectionCard>

      <SectionCard
        className="mt-4"
        title="Incentive details"
        actions={
          editable && (
            <Button
              size="sm"
              onClick={() =>
                update((d) => void d.incentive.details.push({ incentiveType: context.incentiveTypes[0] ?? "", customerCode: "", name: "", teamCount: "", salesPlanned: "", value: "", pct: "" }))
              }
            >
              <Plus /> Add row
            </Button>
          )
        }
      >
        <p className="mb-3 text-xs text-muted-foreground">
          Distributor and No. of Customer names come from the LSP Customer master of {lsp.country}; for Sales Team enter the number of salesmen.
        </p>
        <Table className={gridClass}>
          <TableHeader>
            <TableRow>
              {["No.", "Type of Incentive", "Name / Count", "Sales Planned", "Incentive", "Incentive %"].map((h) => (
                <TableHead key={h} className={headClass}>{h}</TableHead>
              ))}
              {editable && <TableHead className={headClass}>Action</TableHead>}
            </TableRow>
          </TableHeader>
          <TableBody>
            {details.length ? (
              details.map((r, i) => {
                const fromMaster = CUSTOMER_INCENTIVE_TYPES.includes(r.incentiveType);
                const label = r.name ? customerLabel({ code: r.customerCode, name: r.name }) : "";
                return (
                  <TableRow key={i}>
                    <TableCell className="text-xs text-muted-foreground">{i + 1}</TableCell>
                    <TableCell>
                      <CellSelect value={r.incentiveType} options={withSaved(context.incentiveTypes, r.incentiveType)} allowEmpty={false} disabled={!editable} onChange={(v) => setDetail(i, "incentiveType", v)} />
                    </TableCell>
                    <TableCell>
                      {fromMaster ? (
                        <CellSelect value={label} options={withSaved(customerOptions, label)} disabled={!editable} onChange={(v) => setCustomer(i, v)} />
                      ) : r.incentiveType === SALES_TEAM ? (
                        <div className="flex items-center gap-2">
                          <CellInput numeric value={r.teamCount} className="w-24" placeholder="Count" readOnly={!editable} onChange={(e) => setDetail(i, "teamCount", e.target.value)} />
                          <span className="text-xs text-muted-foreground">salesmen</span>
                        </div>
                      ) : (
                        <CellInput value={r.name} className="min-w-48" readOnly={!editable} onChange={(e) => setDetail(i, "name", e.target.value)} />
                      )}
                    </TableCell>
                    <TableCell><CellInput numeric value={r.salesPlanned} readOnly={!editable} onChange={(e) => setDetail(i, "salesPlanned", e.target.value)} /></TableCell>
                    <TableCell><CellInput numeric value={r.value} readOnly={!editable} onChange={(e) => setDetail(i, "value", e.target.value)} /></TableCell>
                    <TableCell title="Incentive / Sales Planned x 100; typing the % fills the Incentive">
                      <CellInput numeric value={r.pct} readOnly={!editable} onChange={(e) => setDetail(i, "pct", e.target.value)} />
                    </TableCell>
                    {editable && <TableCell><DeleteButton onClick={() => update((d) => void d.incentive.details.splice(i, 1))} /></TableCell>}
                  </TableRow>
                );
              })
            ) : (
              <EmptyRow colSpan={7}>No incentive details.</EmptyRow>
            )}
          </TableBody>
        </Table>
      </SectionCard>

      <StepFooter current="incentive" />
    </div>
  );
}
