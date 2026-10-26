import { Plus, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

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
                  <TableCell><CellInput value={r.attachment} placeholder="File name / reference" readOnly={!editable} onChange={(e) => setSummary(i, "attachment", e.target.value)} /></TableCell>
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
