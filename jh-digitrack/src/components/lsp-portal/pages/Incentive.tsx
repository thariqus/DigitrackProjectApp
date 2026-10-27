import { useRef, useState } from "react";
import { Paperclip, Plus, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

import { lspApi, notifyError } from "../api";
import { INCENTIVE_DETAIL_TYPES } from "../constants";
import { fmt, pct } from "../utils";
import { CellInput, CellSelect, EmptyRow, PageHeader, SectionCard, gridClass, headClass } from "../components/shared";
import { SaveDraftButton, StepFooter, useLspEditor } from "../components/editor";
import type { IncentiveDetailRow, IncentiveDetailType, IncentiveSummaryRow } from "../types";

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

export default function Incentive() {
  const { lsp, editable, update } = useLspEditor();
  const { summary, details } = lsp.incentive;

  const setSummary = <K extends keyof IncentiveSummaryRow>(i: number, key: K, value: IncentiveSummaryRow[K]) =>
    update((d) => {
      d.incentive.summary[i][key] = value;
    });
  const setDetail = <K extends keyof IncentiveDetailRow>(i: number, key: K, value: IncentiveDetailRow[K]) =>
    update((d) => {
      d.incentive.details[i][key] = value;
    });

  const addButton = (onClick: () => void) =>
    editable && (
      <Button size="sm" onClick={onClick}>
        <Plus /> Add row
      </Button>
    );

  return (
    <div>
      <PageHeader
        title="Incentive"
        description="Enter the planned incentive schemes and their supporting detail."
        actions={<SaveDraftButton section="Incentive" />}
      />

      <SectionCard
        title="Incentive summary"
        actions={addButton(() =>
          update((d) => void d.incentive.summary.push({ customerCount: "", plannedSale: "", incentiveType: "", value: "", attachment: "" }))
        )}
      >
        <Table className={gridClass}>
          <TableHeader>
            <TableRow>
              {["Serial No.", "No. of Customer", "Planned Sale", "Incentive Type", "Value", "% to Sale", "Attachment"].map((h) => (
                <TableHead key={h} className={headClass}>{h}</TableHead>
              ))}
              {editable && <TableHead className={headClass}>Action</TableHead>}
            </TableRow>
          </TableHeader>
          <TableBody>
            {summary.length ? (
              summary.map((r, i) => (
                <TableRow key={i}>
                  <TableCell className="text-xs text-muted-foreground">{i + 1}</TableCell>
                  <TableCell><CellInput numeric value={r.customerCount} readOnly={!editable} onChange={(e) => setSummary(i, "customerCount", e.target.value)} /></TableCell>
                  <TableCell><CellInput numeric value={r.plannedSale} readOnly={!editable} onChange={(e) => setSummary(i, "plannedSale", e.target.value)} /></TableCell>
                  <TableCell><CellInput value={r.incentiveType} readOnly={!editable} onChange={(e) => setSummary(i, "incentiveType", e.target.value)} /></TableCell>
                  <TableCell><CellInput numeric value={r.value} readOnly={!editable} onChange={(e) => setSummary(i, "value", e.target.value)} /></TableCell>
                  <TableCell className="text-xs font-medium tabular-nums">{fmt(pct(r.value, r.plannedSale))}%</TableCell>
                  <TableCell><AttachmentCell lspId={lsp.id} value={r.attachment} editable={editable} onChange={(url) => setSummary(i, "attachment", url)} /></TableCell>
                  {editable && <TableCell><DeleteButton onClick={() => update((d) => void d.incentive.summary.splice(i, 1))} /></TableCell>}
                </TableRow>
              ))
            ) : (
              <EmptyRow colSpan={8}>No incentive summary rows.</EmptyRow>
            )}
          </TableBody>
        </Table>
      </SectionCard>

      <SectionCard
        className="mt-4"
        title="Incentive details"
        actions={addButton(() =>
          update((d) => void d.incentive.details.push({ type: "Customer", summary: "", no: "", incentiveType: "", names: "" }))
        )}
      >
        <Table className={gridClass}>
          <TableHeader>
            <TableRow>
              {["Type", "Summary", "No.", "Type of Incentive", "Names"].map((h) => (
                <TableHead key={h} className={headClass}>{h}</TableHead>
              ))}
              {editable && <TableHead className={headClass}>Action</TableHead>}
            </TableRow>
          </TableHeader>
          <TableBody>
            {details.length ? (
              details.map((r, i) => (
                <TableRow key={i}>
                  <TableCell>
                    <CellSelect value={r.type} options={INCENTIVE_DETAIL_TYPES} allowEmpty={false} disabled={!editable} onChange={(v) => setDetail(i, "type", v as IncentiveDetailType)} />
                  </TableCell>
                  <TableCell><CellInput value={r.summary} readOnly={!editable} onChange={(e) => setDetail(i, "summary", e.target.value)} /></TableCell>
                  <TableCell><CellInput numeric value={r.no} readOnly={!editable} onChange={(e) => setDetail(i, "no", e.target.value)} /></TableCell>
                  <TableCell><CellInput value={r.incentiveType} readOnly={!editable} onChange={(e) => setDetail(i, "incentiveType", e.target.value)} /></TableCell>
                  <TableCell><CellInput value={r.names} className="min-w-48" readOnly={!editable} onChange={(e) => setDetail(i, "names", e.target.value)} /></TableCell>
                  {editable && <TableCell><DeleteButton onClick={() => update((d) => void d.incentive.details.splice(i, 1))} /></TableCell>}
                </TableRow>
              ))
            ) : (
              <EmptyRow colSpan={6}>No incentive details.</EmptyRow>
            )}
          </TableBody>
        </Table>
      </SectionCard>

      <StepFooter current="incentive" />
    </div>
  );
}
