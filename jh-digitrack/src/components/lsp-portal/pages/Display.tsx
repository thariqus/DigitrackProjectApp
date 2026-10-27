import { Plus, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

import { useLspStore } from "../store";
import { CellInput, CellSelect, DisplaySummaryTable, EmptyRow, PageHeader, SectionCard, gridClass, headClass } from "../components/shared";
import { SaveDraftButton, StepFooter, useLspEditor } from "../components/editor";
import type { DisplayOutlet } from "../types";

type EditableKey = Exclude<keyof DisplayOutlet, "rowName" | "channel">;

/** Outlets are typed in (there is no outlet master); code and name are required on submit. */
const COLUMNS: { key: EditableKey; label: string; type: "text" | "date" | "number" }[] = [
  { key: "code", label: "Customer Code *", type: "text" },
  { key: "name", label: "Customer Name *", type: "text" },
  { key: "group", label: "Group", type: "text" },
  { key: "hierarchy", label: "Hierarchy", type: "text" },
  { key: "remark", label: "Display Type / Remark", type: "text" },
  { key: "startDate", label: "Start Date", type: "date" },
  { key: "tentativeDate", label: "Tentative Date", type: "date" },
  { key: "salesValue", label: "Sales Value", type: "number" },
  { key: "displayAmount", label: "Display Amount", type: "number" },
  { key: "actualSales", label: "Actual Sales", type: "number" },
];

const emptyOutlet = (): DisplayOutlet => ({
  code: "",
  name: "",
  group: "",
  hierarchy: "",
  channel: "",
  remark: "",
  startDate: "",
  tentativeDate: "",
  salesValue: "",
  displayAmount: "",
  actualSales: "",
});

export default function Display() {
  const { lsp, editable, update } = useLspEditor();
  const { context } = useLspStore();
  const outlets = lsp.display.selected;

  return (
    <div>
      <PageHeader
        title="Display"
        description="Add the display outlets and their details. The display summary below builds itself from the outlets."
        actions={<SaveDraftButton section="Display" />}
      />

      <SectionCard title="Display summary">
        <DisplaySummaryTable outlets={outlets} />
      </SectionCard>

      <SectionCard
        className="mt-4"
        title={`Display outlets (${outlets.length})`}
        actions={
          editable && (
            <Button size="sm" onClick={() => update((d) => void d.display.selected.push(emptyOutlet()))}>
              <Plus /> Add outlet
            </Button>
          )
        }
      >
        <Table className={gridClass}>
          <TableHeader>
            <TableRow>
              <TableHead className={headClass}>#</TableHead>
              {COLUMNS.slice(0, 4).map((c) => (
                <TableHead key={c.key} className={headClass}>{c.label}</TableHead>
              ))}
              <TableHead className={headClass}>Channel</TableHead>
              {COLUMNS.slice(4).map((c) => (
                <TableHead key={c.key} className={headClass}>{c.label}</TableHead>
              ))}
              {editable && <TableHead className={headClass} />}
            </TableRow>
          </TableHeader>
          <TableBody>
            {outlets.length ? (
              outlets.map((r, i) => {
                const cell = (c: (typeof COLUMNS)[number]) => (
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
                );
                return (
                  <TableRow key={r.rowName ?? `new-${i}`}>
                    <TableCell className="text-xs text-muted-foreground">{i + 1}</TableCell>
                    {COLUMNS.slice(0, 4).map(cell)}
                    <TableCell>
                      <CellSelect
                        value={r.channel}
                        options={context.channels}
                        disabled={!editable}
                        onChange={(v) =>
                          update((d) => {
                            d.display.selected[i].channel = v;
                          })
                        }
                      />
                    </TableCell>
                    {COLUMNS.slice(4).map(cell)}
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
                );
              })
            ) : (
              <EmptyRow colSpan={COLUMNS.length + 3}>No display outlets. Use Add outlet to enter one.</EmptyRow>
            )}
          </TableBody>
        </Table>
      </SectionCard>

      <StepFooter current="display" />
    </div>
  );
}
