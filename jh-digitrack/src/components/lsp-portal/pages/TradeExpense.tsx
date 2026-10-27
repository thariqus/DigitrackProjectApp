import { useState } from "react";
import { Plus, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

import { TRADE_CONFIG, TRADE_TYPES } from "../constants";
import { useLspStore } from "../store";
import { calcTradeField, fmt } from "../utils";
import { CellInput, CellSelect, EmptyRow, PageHeader, SectionCard, gridClass, headClass } from "../components/shared";
import { SaveDraftButton, StepFooter, useLspEditor } from "../components/editor";
import type { TradeType } from "../types";

export default function TradeExpense() {
  const { lsp, editable, update } = useLspEditor();
  const { context } = useLspStore();
  const [active, setActive] = useState<TradeType>("sellIn");

  const cfg = TRADE_CONFIG[active];
  const rows = lsp.tradeExpense[active];

  const setCell = (index: number, key: string, value: string) =>
    update((d) => {
      d.tradeExpense[active][index][key] = value;
    });

  return (
    <div>
      <PageHeader
        title="Trade Expense"
        description="Plan applicable trade expense activities. Only the rows you need have to be completed."
        actions={<SaveDraftButton section="Trade Expense" />}
      />

      <SectionCard>
        <div className="mb-4 flex flex-wrap gap-1.5">
          {TRADE_TYPES.map((type) => {
            const count = lsp.tradeExpense[type].length;
            return (
              <button
                key={type}
                type="button"
                onClick={() => setActive(type)}
                className={cn(
                  "flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-semibold transition-colors",
                  type === active ? "border-primary bg-primary text-primary-foreground" : "bg-white text-gray-600 hover:bg-primary/5"
                )}
              >
                {TRADE_CONFIG[type].label}
                {count > 0 && (
                  <span className={cn("rounded-full px-1.5 text-[10px]", type === active ? "bg-white/25" : "bg-gray-100")}>{count}</span>
                )}
              </button>
            );
          })}
        </div>

        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-gray-900">{cfg.label} expenses</h3>
          {editable && (
            <Button size="sm" onClick={() => update((d) => void d.tradeExpense[active].push({}))}>
              <Plus /> Add row
            </Button>
          )}
        </div>

        <Table className={gridClass}>
          <TableHeader>
            <TableRow>
              <TableHead className={headClass}>#</TableHead>
              {cfg.columns.map((c) => (
                <TableHead key={c.key} className={headClass}>
                  {c.label}
                </TableHead>
              ))}
              {editable && <TableHead className={headClass}>Action</TableHead>}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.length ? (
              rows.map((row, i) => (
                <TableRow key={i}>
                  <TableCell className="text-xs text-muted-foreground">{i + 1}</TableCell>
                  {cfg.columns.map((c) => {
                    if (c.kind === "calc") {
                      const v = calcTradeField(active, row, c.key);
                      return (
                        <TableCell key={c.key} className="text-xs font-medium tabular-nums">
                          {fmt(v)}{c.key === "spendPct" && "%"}
                        </TableCell>
                      );
                    }
                    if (c.kind === "select") {
                      return (
                        <TableCell key={c.key}>
                          <CellSelect value={String(row[c.key] ?? "")} options={c.source ? context[c.source] : []} disabled={!editable} onChange={(v) => setCell(i, c.key, v)} />
                        </TableCell>
                      );
                    }
                    return (
                      <TableCell key={c.key}>
                        <CellInput
                          numeric={c.kind === "number"}
                          value={row[c.key] ?? ""}
                          readOnly={!editable}
                          onChange={(e) => setCell(i, c.key, e.target.value)}
                        />
                      </TableCell>
                    );
                  })}
                  {editable && (
                    <TableCell>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7 text-red-600 hover:bg-red-50 hover:text-red-700"
                        title="Delete row"
                        onClick={() => update((d) => void d.tradeExpense[active].splice(i, 1))}
                      >
                        <X />
                      </Button>
                    </TableCell>
                  )}
                </TableRow>
              ))
            ) : (
              <EmptyRow colSpan={cfg.columns.length + 2}>No rows added for {cfg.label}.</EmptyRow>
            )}
          </TableBody>
        </Table>

        <label className="mt-5 flex flex-col gap-1.5">
          <span className="text-xs font-medium text-gray-600">Notes (optional)</span>
          <Textarea
            value={lsp.tradeNotes}
            disabled={!editable}
            placeholder="Add remarks..."
            onChange={(e) => update((d) => void (d.tradeNotes = e.target.value))}
          />
        </label>
      </SectionCard>

      <StepFooter current="trade" />
    </div>
  );
}
