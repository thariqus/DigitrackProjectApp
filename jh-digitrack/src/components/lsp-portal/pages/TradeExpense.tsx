import { useState } from "react";
import { AlertTriangle, Plus, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

import { OTHER_REMARK, PRICED_TYPES, TRADE_CONFIG, TRADE_TYPES } from "../constants";
import { useLspArticles, useLspCustomers, useLspStore } from "../store";
import {
  applyPrices,
  articleChoices,
  cellValue,
  customerChoices,
  fmt,
  isManualPrice,
  rowWarning,
  setArticleCell,
  setCustomerCell,
  visibleColumns,
  withSaved,
} from "../utils";
import { CellInput, CellSelect, EmptyRow, PageHeader, SectionCard, gridClass, headClass } from "../components/shared";
import { SaveDraftButton, StepFooter, useLspEditor } from "../components/editor";
import type { TradeColumn, TradeRow, TradeType } from "../types";

const PERCENT_KEYS = new Set(["spendPct"]);

export default function TradeExpense() {
  const { lsp, editable, update } = useLspEditor();
  const { context } = useLspStore();
  const [active, setActive] = useState<TradeType>("sellIn");
  const { data: customers = [], isLoading: customersLoading } = useLspCustomers(lsp.country);
  const { data: articles = [], isLoading: articlesLoading } = useLspArticles(lsp.country, lsp.brand);

  const columns = visibleColumns(active, lsp.logic);
  const rows = lsp.tradeExpense[active];
  const priced = PRICED_TYPES.includes(active);
  const hasArticles = columns.some((c) => c.kind === "article");

  const setCell = (index: number, key: string, value: string) =>
    update((d) => {
      d.tradeExpense[active][index][key] = value;
    });

  /** Channel -> Hierarchy -> Customer; the articles and their prices depend on the channel. */
  const setCustomer = (index: number, key: string, value: string) =>
    update((d) => {
      const row = d.tradeExpense[active][index];
      setCustomerCell(row, key, value, customers);
      if (key === "channel" && hasArticles) {
        // Articles are priced per channel: keep the ones the new channel has
        const choices = articleChoices(articles, row, active);
        if (!choices.articleCode.includes(String(row.articleCode ?? ""))) row.articleCode = row.articleName = "";
        if (!choices.focArticleCode.includes(String(row.focArticleCode ?? ""))) row.focArticleCode = row.focArticleName = "";
        if (priced) applyPrices(active, row, articles);
      }
    });

  const setArticle = (index: number, key: string, value: string) =>
    update((d) => {
      const row = d.tradeExpense[active][index];
      setArticleCell(row, key, value, articles);
      if (priced) applyPrices(active, row, articles);
    });

  const setSelect = (index: number, column: TradeColumn, value: string) =>
    update((d) => {
      const row = d.tradeExpense[active][index];
      row[column.key] = value;
      // The price depends on Article + UOM
      if (column.key === "uom" && priced) applyPrices(active, row, articles);
      if (column.key === "remark" && value !== OTHER_REMARK) row.remarkOther = "";
    });

  const renderCell = (row: TradeRow, i: number, c: TradeColumn, choices: Record<string, Record<string, string[]>>) => {
    if (c.kind === "calc" || c.derived?.(row, lsp.logic)) {
      const v = cellValue(active, row, c, lsp.logic);
      return (
        <TableCell key={c.key} className="bg-gray-50/60 text-xs font-medium tabular-nums" title={c.hint}>
          {typeof v === "string" ? v : fmt(v)}
          {PERCENT_KEYS.has(c.key) && "%"}
        </TableCell>
      );
    }
    if (c.kind === "price") {
      if (isManualPrice(active, row, c.key, articles)) {
        const missing = editable && !(Number(row[c.key]) > 0);
        return (
          <TableCell key={c.key} title="Not in the LSP PTT Cost master for this article and UOM (or Select All): enter it">
            <CellInput
              numeric
              value={row[c.key] ?? ""}
              readOnly={!editable}
              className={cn("border-amber-300 bg-amber-50", missing && "border-red-400")}
              onChange={(e) => setCell(i, c.key, e.target.value)}
            />
          </TableCell>
        );
      }
      return (
        <TableCell key={c.key} className="bg-gray-50 text-xs tabular-nums text-gray-700" title="From the LSP PTT Cost master (article and UOM)">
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
      const value = String(row[c.key] ?? "");
      return (
        <TableCell key={c.key}>
          <CellSelect value={value} options={withSaved(c.source ? context[c.source] : [], value)} disabled={!editable} onChange={(v) => setSelect(i, c, v)} />
        </TableCell>
      );
    }
    const otherOff = c.key === "remarkOther" && row.remark !== OTHER_REMARK;
    return (
      <TableCell key={c.key}>
        <CellInput
          numeric={c.kind === "number"}
          value={row[c.key] ?? ""}
          readOnly={!editable || otherOff}
          placeholder={otherOff ? "-" : undefined}
          onChange={(e) => setCell(i, c.key, e.target.value)}
        />
      </TableCell>
    );
  };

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
            No customers for {lsp.country || "this region"} in the LSP Customer master. Ask LSP Support to add them to pick Channel, Hierarchy and Customer.
          </p>
        )}

        {editable && hasArticles && !articlesLoading && !articles.length && (
          <p className="mb-3 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
            No {lsp.brand} articles for {lsp.country || "this region"} in the LSP PTT Cost master. Ask LSP Support to add them to pick articles and their PTT / Cost.
          </p>
        )}

        {priced && (
          <p className="mb-3 text-xs text-muted-foreground">
            Original PTT and Cost come from the LSP PTT Cost master for the article and UOM. Amber cells are not in the master (or the article is
            Select All): enter them before submitting.
          </p>
        )}

        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-gray-900">
            {TRADE_CONFIG[active].label} expenses
            {active === "qps" && <span className="ml-2 font-normal text-muted-foreground">({lsp.logic.qpsLogic})</span>}
            {active === "marginSupport" && <span className="ml-2 font-normal text-muted-foreground">({lsp.logic.marginSupportLogic})</span>}
          </h3>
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
              {columns.map((c) => (
                <TableHead key={c.key} className={headClass} title={c.hint}>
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
                const choices = {
                  customer: customerChoices(customers, row),
                  article: hasArticles ? articleChoices(articles, row, active) : {},
                };
                const warning = rowWarning(active, row, lsp.logic);
                return (
                  <TableRow key={i} className={cn(warning && "bg-red-50/60")}>
                    <TableCell className="text-xs text-muted-foreground">
                      <span className="flex items-center gap-1">
                        {i + 1}
                        {warning && (
                          <span title={warning}>
                            <AlertTriangle className="h-3.5 w-3.5 text-red-600" />
                          </span>
                        )}
                      </span>
                    </TableCell>
                    {columns.map((c) => renderCell(row, i, c, choices))}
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
              <EmptyRow colSpan={columns.length + 2}>No rows added for {TRADE_CONFIG[active].label}.</EmptyRow>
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
