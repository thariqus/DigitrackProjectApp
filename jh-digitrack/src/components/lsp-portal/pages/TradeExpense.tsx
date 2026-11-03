import { useState } from "react";
import { Plus, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

import { TRADE_CONFIG, TRADE_TYPES } from "../constants";
import { useLspArticles, useLspCustomers, useLspStore } from "../store";
import {
  applyPrices,
  articleChoices,
  calcTradeField,
  customerChoices,
  fmt,
  hasManualPrices,
  setArticleCell,
  setCustomerCell,
  withSaved,
} from "../utils";
import { CellInput, CellSelect, EmptyRow, PageHeader, SectionCard, gridClass, headClass } from "../components/shared";
import { SaveDraftButton, StepFooter, useLspEditor } from "../components/editor";
import type { TradeRow, TradeType } from "../types";

export default function TradeExpense() {
  const { lsp, editable, update } = useLspEditor();
  const { context } = useLspStore();
  const [active, setActive] = useState<TradeType>("sellIn");
  const { data: customers = [], isLoading: customersLoading } = useLspCustomers(lsp.country);
  const { data: articles = [], isLoading: articlesLoading } = useLspArticles(lsp.country);

  const cfg = TRADE_CONFIG[active];
  const rows = lsp.tradeExpense[active];
  const hasArticles = cfg.columns.some((c) => c.kind === "article");

  const setCell = (index: number, key: string, value: string) =>
    update((d) => {
      d.tradeExpense[active][index][key] = value;
    });

  /** Original PTT / Cost from the LSP PTT Cost master, unless the row's prices are entered manually (FOC in CTN). */
  const reprice = (row: TradeRow) => {
    if (!hasManualPrices(active, row)) applyPrices(row, articles);
  };

  /** Channel -> Hierarchy -> Customer; the articles and their prices depend on the channel. */
  const setCustomer = (index: number, key: string, value: string) =>
    update((d) => {
      const row = d.tradeExpense[active][index];
      setCustomerCell(row, key, value, customers);
      if (key === "channel" && hasArticles) {
        // Articles are priced per channel: keep the ones the new channel has
        const choices = articleChoices(articles, row);
        if (!choices.articleCode.includes(String(row.articleCode ?? ""))) row.articleCode = row.articleName = "";
        if (!choices.focArticleCode.includes(String(row.focArticleCode ?? ""))) row.focArticleCode = row.focArticleName = "";
        reprice(row);
      }
    });

  const setArticle = (index: number, key: string, value: string) =>
    update((d) => {
      const row = d.tradeExpense[active][index];
      setArticleCell(row, key, value, articles);
      reprice(row);
    });

  /** FOC in CTN: the EA prices of the master do not apply, so they are cleared for manual entry; back to EA fetches them again. */
  const setUom = (index: number, value: string) =>
    update((d) => {
      const row = d.tradeExpense[active][index];
      const wasManual = hasManualPrices(active, row);
      row.uom = value;
      if (hasManualPrices(active, row)) {
        if (!wasManual) row.originalPtt = row.cost = "";
      } else if (wasManual) {
        applyPrices(row, articles);
      }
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

        {editable && !customersLoading && !customers.length && (
          <p className="mb-3 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
            No customers for {lsp.country || "this country"} in the LSP Customer master. Ask an administrator to add them to pick Channel, Hierarchy and Customer.
          </p>
        )}

        {editable && hasArticles && !articlesLoading && !articles.length && (
          <p className="mb-3 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
            No articles for {lsp.country || "this country"} in the LSP PTT Cost master. Ask an administrator to add them to pick articles and their PTT / Cost.
          </p>
        )}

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
              rows.map((row, i) => {
                // Narrowed per row once; the dropdowns of the row share them
                const choices = { customer: customerChoices(customers, row), article: hasArticles ? articleChoices(articles, row) : {} };
                return (
                  <TableRow key={i}>
                    <TableCell className="text-xs text-muted-foreground">{i + 1}</TableCell>
                    {cfg.columns.map((c) => {
                      if (c.kind === "calc") {
                        const v = calcTradeField(active, row, c.key);
                        return (
                          <TableCell key={c.key} className="text-xs font-medium tabular-nums">
                            {typeof v === "string" ? v : fmt(v)}{c.key === "spendPct" && "%"}
                          </TableCell>
                        );
                      }
                      if (c.kind === "price") {
                        if (hasManualPrices(active, row)) {
                          return (
                            <TableCell key={c.key} title="UOM CTN: enter manually">
                              <CellInput numeric value={row[c.key] ?? ""} readOnly={!editable} onChange={(e) => setCell(i, c.key, e.target.value)} />
                            </TableCell>
                          );
                        }
                        return (
                          <TableCell key={c.key} className="bg-gray-50 text-xs tabular-nums text-gray-700" title="From the LSP PTT Cost master (EA price)">
                            {fmt(row[c.key])}
                          </TableCell>
                        );
                      }
                      if (c.kind === "customer" || c.kind === "article") {
                        const value = String(row[c.key] ?? "");
                        return (
                          <TableCell key={c.key}>
                            <CellSelect
                              value={value}
                              options={withSaved(choices[c.kind][c.key] ?? [], value)}
                              disabled={!editable}
                              onChange={(v) => (c.kind === "customer" ? setCustomer : setArticle)(i, c.key, v)}
                            />
                          </TableCell>
                        );
                      }
                      if (c.kind === "select") {
                        return (
                          <TableCell key={c.key}>
                            <CellSelect value={String(row[c.key] ?? "")} options={c.source ? context[c.source] : []} disabled={!editable} onChange={(v) => (c.key === "uom" ? setUom(i, v) : setCell(i, c.key, v))} />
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
                );
              })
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
