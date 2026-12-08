import { useMemo, useState } from "react";
import { Plus, Search, X } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

import { useLspCustomers, useLspStore } from "../store";
import { displayDays, fmt, pct, withSaved } from "../utils";
import { CellInput, CellSelect, DisplaySummaryTable, EmptyRow, PageHeader, SectionCard, gridClass, headClass } from "../components/shared";
import { SaveDraftButton, StepFooter, useLspEditor } from "../components/editor";
import type { DisplayOutlet, LspCustomer } from "../types";

type InputKey = "startDate" | "tentativeDate" | "salesValue" | "displayAmount";

const DATES: { key: InputKey; label: string }[] = [
  { key: "startDate", label: "Start Date" },
  { key: "tentativeDate", label: "Tentative Date" },
];
const AMOUNTS: { key: InputKey; label: string }[] = [
  { key: "salesValue", label: "Projected Sales Value" },
  { key: "displayAmount", label: "Display Amount" },
];
const HEADERS = ["Group (Channel)", "Hierarchy", "Customer Code", "Customer Name", "Display Type / Remark", "Start Date", "Tentative Date", "No. of Days", "Projected Sales Value", "Display Amount", "% Spend"];

/** The outlet list shows this many matches; the search narrows the rest. */
const LIST_LIMIT = 100;

/** A code can cover several outlets and a customer can be in more than one channel. */
const outletKey = (o: Pick<LspCustomer, "code" | "name" | "channel">) => `${o.code}|${o.name}|${o.channel}`;

const newOutlet = (c: LspCustomer): DisplayOutlet => ({
  code: c.code,
  name: c.name,
  hierarchy: c.hierarchy,
  channel: c.channel,
  remark: "",
  startDate: "",
  tentativeDate: "",
  salesValue: "",
  displayAmount: "",
});

export default function Display() {
  const { lsp, editable, update } = useLspEditor();
  const { context } = useLspStore();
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
        description="Select outlets and enter the display details; the summary groups them by channel and display type (Expense % = Display Amount / Sales Projection)."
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
                  <TableHead className={headClass}>Add</TableHead>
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
                        {/* The outlet moves to Selected outlets, so a button (not a checkbox that would never show its tick) */}
                        <Button
                          variant="outline"
                          size="sm"
                          className="h-7 gap-1 px-2 text-xs"
                          disabled={!editable}
                          title="Add to the selected outlets"
                          onClick={() => {
                            update((d) => void d.display.selected.push(newOutlet(c)));
                            toast.success(`${c.name} added to the selected outlets`);
                          }}
                        >
                          <Plus className="h-3.5 w-3.5" />
                          Add
                        </Button>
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
                  {HEADERS.map((h) => (
                    <TableHead key={h} className={headClass}>{h}</TableHead>
                  ))}
                  {editable && <TableHead className={headClass}>Action</TableHead>}
                </TableRow>
              </TableHeader>
              <TableBody>
                {outlets.length ? (
                  outlets.map((r, i) => {
                    const set = (key: InputKey | "remark", value: string) =>
                      update((d) => {
                        d.display.selected[i][key] = value;
                      });
                    const days = displayDays(r);
                    return (
                      <TableRow key={r.rowName ?? outletKey(r)}>
                        <TableCell className="text-xs">{r.channel}</TableCell>
                        <TableCell className="text-xs">{r.hierarchy}</TableCell>
                        <TableCell className="text-xs tabular-nums">{r.code}</TableCell>
                        <TableCell className="min-w-40 text-xs">{r.name}</TableCell>
                        <TableCell>
                          <CellSelect value={r.remark} options={withSaved(context.displayTypes, r.remark)} disabled={!editable} onChange={(v) => set("remark", v)} />
                        </TableCell>
                        {DATES.map((c) => (
                          <TableCell key={c.key}>
                            <CellInput type="date" value={r[c.key]} readOnly={!editable} onChange={(e) => set(c.key, e.target.value)} />
                          </TableCell>
                        ))}
                        <TableCell className={days < 0 ? "text-xs font-semibold text-red-600" : "bg-gray-50/60 text-xs tabular-nums"} title="Tentative Date - Start Date + 1">
                          {days || "-"}
                        </TableCell>
                        {AMOUNTS.map((c) => (
                          <TableCell key={c.key}>
                            <CellInput numeric value={r[c.key]} readOnly={!editable} onChange={(e) => set(c.key, e.target.value)} />
                          </TableCell>
                        ))}
                        <TableCell className="bg-gray-50/60 text-xs tabular-nums" title="Display Amount / Projected Sales Value">
                          {fmt(pct(r.displayAmount, r.salesValue))}%
                        </TableCell>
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
                  <EmptyRow colSpan={HEADERS.length + 1}>Select outlets from the outlet selection list.</EmptyRow>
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
