import { useState } from "react";
import { Plus, Search, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";

import { OUTLETS } from "../constants";
import { CellInput, DisplaySummaryTable, EmptyRow, PageHeader, SectionCard, gridClass, headClass } from "../components/shared";
import { SaveDraftButton, StepFooter, useLspEditor } from "../components/editor";
import type { DisplayOutlet } from "../types";

type EditableKey = "remark" | "startDate" | "tentativeDate" | "salesValue" | "displayAmount" | "actualSales";

const SELECTED_COLUMNS: { key: EditableKey; label: string; type: "text" | "date" | "number" }[] = [
  { key: "remark", label: "Display Type / Remark", type: "text" },
  { key: "startDate", label: "Start Date", type: "date" },
  { key: "tentativeDate", label: "Tentative Date", type: "date" },
  { key: "salesValue", label: "Sales Value", type: "number" },
  { key: "displayAmount", label: "Display Amount", type: "number" },
  { key: "actualSales", label: "Actual Sales", type: "number" },
];

export default function Display() {
  const { lsp, editable, update } = useLspEditor();
  const [search, setSearch] = useState("");

  const selected = lsp.display.selected;
  const q = search.toLowerCase();
  const available = OUTLETS.filter(
    (o) =>
      !selected.some((s) => s.code === o.code) &&
      `${o.group} ${o.hierarchy} ${o.code} ${o.name}`.toLowerCase().includes(q)
  );

  const addOutlet = (code: string) => {
    const o = OUTLETS.find((x) => x.code === code);
    if (!o) return;
    const row: DisplayOutlet = { ...o, remark: "", startDate: "", tentativeDate: "", salesValue: "", displayAmount: "", actualSales: "" };
    update((d) => void d.display.selected.push(row));
  };

  return (
    <div>
      <PageHeader
        title="Display"
        description="Select outlets and enter the display details. The display summary below builds itself from the selected outlets."
        actions={<SaveDraftButton section="Display" />}
      />

      <SectionCard title="Display summary">
        <DisplaySummaryTable outlets={selected} />
      </SectionCard>

      <div className="mt-4 grid gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <SectionCard title="Outlet selection">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search customer code or name..." className="bg-white pl-8" />
          </div>
          <Table className={cn("mt-3", gridClass)}>
            <TableHeader>
              <TableRow>
                {["Group", "Hierarchy", "Code", "Customer Name", ""].map((h) => (
                  <TableHead key={h} className={headClass}>{h}</TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {available.length ? (
                available.map((o) => (
                  <TableRow key={o.code}>
                    <TableCell className="text-xs">{o.group}</TableCell>
                    <TableCell className="text-xs">{o.hierarchy}</TableCell>
                    <TableCell className="text-xs">{o.code}</TableCell>
                    <TableCell className="text-xs font-medium">{o.name}</TableCell>
                    <TableCell className="text-right">
                      {editable && (
                        <Button size="sm" variant="outline" className="h-7" onClick={() => addOutlet(o.code)}>
                          <Plus /> Add
                        </Button>
                      )}
                    </TableCell>
                  </TableRow>
                ))
              ) : (
                <EmptyRow colSpan={5}>No outlets found.</EmptyRow>
              )}
            </TableBody>
          </Table>
        </SectionCard>

        <SectionCard title={`Selected outlets (${selected.length})`}>
          <Table className={gridClass}>
            <TableHeader>
              <TableRow>
                <TableHead className={headClass}>Code</TableHead>
                <TableHead className={headClass}>Customer Name</TableHead>
                {SELECTED_COLUMNS.map((c) => (
                  <TableHead key={c.key} className={headClass}>{c.label}</TableHead>
                ))}
                {editable && <TableHead className={headClass} />}
              </TableRow>
            </TableHeader>
            <TableBody>
              {selected.length ? (
                selected.map((r, i) => (
                  <TableRow key={r.code}>
                    <TableCell className="text-xs">{r.code}</TableCell>
                    <TableCell className="text-xs font-medium whitespace-nowrap">{r.name}</TableCell>
                    {SELECTED_COLUMNS.map((c) => (
                      <TableCell key={c.key}>
                        <CellInput
                          type={c.type === "date" ? "date" : undefined}
                          numeric={c.type === "number"}
                          value={r[c.key]}
                          readOnly={!editable}
                          onChange={(e) =>
                            update((d) => {
                              d.display.selected[i][c.key] = e.target.value;
                            })
                          }
                        />
                      </TableCell>
                    ))}
                    {editable && (
                      <TableCell>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7 text-red-600 hover:bg-red-50 hover:text-red-700"
                          title="Remove outlet"
                          onClick={() => update((d) => void d.display.selected.splice(i, 1))}
                        >
                          <X />
                        </Button>
                      </TableCell>
                    )}
                  </TableRow>
                ))
              ) : (
                <EmptyRow colSpan={SELECTED_COLUMNS.length + 3}>Add outlets from the outlet list.</EmptyRow>
              )}
            </TableBody>
          </Table>
        </SectionCard>
      </div>

      <StepFooter current="display" />
    </div>
  );
}
