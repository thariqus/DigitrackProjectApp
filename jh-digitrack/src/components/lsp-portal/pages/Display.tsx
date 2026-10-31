import { useMemo, useState } from "react";
import { Search, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

import { useLspCustomers } from "../store";
import { CellInput, DisplaySummaryTable, EmptyRow, PageHeader, SectionCard, gridClass, headClass } from "../components/shared";
import { SaveDraftButton, StepFooter, useLspEditor } from "../components/editor";
import type { DisplayOutlet, LspCustomer } from "../types";

type InputKey = "remark" | "startDate" | "tentativeDate" | "salesValue" | "displayAmount" | "actualSales";

const INPUTS: { key: InputKey; label: string; type: "text" | "date" | "number" }[] = [
  { key: "remark", label: "Display Type / Remark", type: "text" },
  { key: "startDate", label: "Start Date", type: "date" },
  { key: "tentativeDate", label: "Tentative Date", type: "date" },
  { key: "salesValue", label: "Sales Value", type: "number" },
  { key: "displayAmount", label: "Display Amount", type: "number" },
  { key: "actualSales", label: "Actual Sales", type: "number" },
];

/** The outlet list shows this many matches; the search narrows the rest. */
const LIST_LIMIT = 100;

/** A code can cover several outlets and a customer can be in more than one channel. */
const outletKey = (o: Pick<LspCustomer, "code" | "name" | "channel">) => `${o.code}|${o.name}|${o.channel}`;

const newOutlet = (c: LspCustomer): DisplayOutlet => ({
  code: c.code,
  name: c.name,
  group: "",
  hierarchy: c.hierarchy,
  channel: c.channel,
  remark: "",
  startDate: "",
  tentativeDate: "",
  salesValue: "",
  displayAmount: "",
  actualSales: "",
});

export default function Display() {
  const { lsp, editable, update } = useLspEditor();
  const { data: customers = [], isLoading: customersLoading } = useLspCustomers(lsp.country);
  const [search, setSearch] = useState("");
  const outlets = lsp.display.selected;

  // Outlets of the LSP Customer master not selected yet, matching the search
  const available = useMemo(() => {
    const selected = new Set(outlets.map(outletKey));
    const q = search.trim().toLowerCase();
    return customers.filter(
      (c) =>
        !selected.has(outletKey(c)) &&
        (!q || `${c.channel} ${c.hierarchy} ${c.code} ${c.name}`.toLowerCase().includes(q))
    );
  }, [customers, outlets, search]);

  return (
    <div>
      <PageHeader
        title="Display"
        description="Select outlets, enter display details, and the display summary builds itself from the selected outlets."
        actions={<SaveDraftButton section="Display" />}
      />

      <SectionCard title="Display summary">
        <DisplaySummaryTable outlets={outlets} />
      </SectionCard>

      <div className="mt-4 grid gap-4 xl:grid-cols-[1fr_1.25fr]">
        <SectionCard title="Outlet selection">
          <div className="relative">
            <Search className="absolute top-2.5 left-2.5 h-4 w-4 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search customer code, name, hierarchy or channel..."
              className="bg-white pl-8"
            />
          </div>
          {editable && !customersLoading && !customers.length && (
            <p className="mt-3 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
              No customers for {lsp.country || "this country"} in the LSP Customer master. Ask an administrator to add them to select display outlets.
            </p>
          )}
          <div className="mt-3 max-h-[480px] overflow-auto">
            <Table className={gridClass}>
              <TableHeader>
                <TableRow>
                  <TableHead className={headClass}>Select</TableHead>
                  <TableHead className={headClass}>Channel</TableHead>
                  <TableHead className={headClass}>Hierarchy</TableHead>
                  <TableHead className={headClass}>Customer Code</TableHead>
                  <TableHead className={headClass}>Customer Name</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {available.length ? (
                  available.slice(0, LIST_LIMIT).map((c) => (
                    <TableRow key={outletKey(c)}>
                      <TableCell className="text-center">
                        <input
                          type="checkbox"
                          className="h-4 w-4 accent-primary"
                          disabled={!editable}
                          title="Add to the selected outlets"
                          onChange={() => update((d) => void d.display.selected.push(newOutlet(c)))}
                        />
                      </TableCell>
                      <TableCell className="text-xs">{c.channel}</TableCell>
                      <TableCell className="text-xs">{c.hierarchy}</TableCell>
                      <TableCell className="text-xs tabular-nums">{c.code}</TableCell>
                      <TableCell className="text-xs">{c.name}</TableCell>
                    </TableRow>
                  ))
                ) : (
                  <EmptyRow colSpan={5}>{customersLoading ? "Loading outlets..." : "No outlets found."}</EmptyRow>
                )}
              </TableBody>
            </Table>
          </div>
          {available.length > LIST_LIMIT && (
            <p className="mt-2 text-xs text-muted-foreground">
              Showing {LIST_LIMIT} of {available.length.toLocaleString()} outlets. Search to find others.
            </p>
          )}
        </SectionCard>

        <SectionCard title={`Selected outlets (${outlets.length})`}>
          <div className="overflow-auto">
            <Table className={gridClass}>
              <TableHeader>
                <TableRow>
                  <TableHead className={headClass}>Customer Code</TableHead>
                  <TableHead className={headClass}>Customer Name</TableHead>
                  {INPUTS.map((c) => (
                    <TableHead key={c.key} className={headClass}>{c.label}</TableHead>
                  ))}
                  {editable && <TableHead className={headClass}>Action</TableHead>}
                </TableRow>
              </TableHeader>
              <TableBody>
                {outlets.length ? (
                  outlets.map((r, i) => (
                    <TableRow key={r.rowName ?? outletKey(r)}>
                      <TableCell className="text-xs tabular-nums">{r.code}</TableCell>
                      <TableCell className="min-w-40 text-xs" title={`${r.channel} / ${r.hierarchy}`}>{r.name}</TableCell>
                      {INPUTS.map((c) => (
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
                  <EmptyRow colSpan={INPUTS.length + 3}>Select outlets from the outlet selection list.</EmptyRow>
                )}
              </TableBody>
            </Table>
          </div>
        </SectionCard>
      </div>

      <StepFooter current="display" />
    </div>
  );
}
