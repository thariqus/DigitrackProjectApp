import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";

import { useCurrentJhUser } from "@/hooks/auth";

import { emptyLsp, newLspId } from "./utils";
import type { Lsp, LspRole } from "./types";

/**
 * Client-side store for the LSP Portal.
 *
 * Records live in this browser's localStorage until LSP DocTypes and APIs exist
 * on the Frappe side. Pages only talk to `useLspStore()`, so swapping this
 * provider for React Query hooks later does not touch the pages.
 */

const STORAGE_KEY = "jh_lsp_portal_records_v1";
const CURRENT_KEY = "jh_lsp_portal_current_v1";

function seedLsps(): Lsp[] {
  const sep = emptyLsp({ month: "Sep 2026", country: "UAE", brand: "RKG", createdBy: "BM-01" });
  Object.assign(sep, {
    id: "LSP-SEP26-UAE-RKG",
    status: "Approved",
    approvedBy: "DGM",
    approvedAt: "2026-09-08T10:00:00.000Z",
    createdAt: "2026-09-03T08:00:00.000Z",
    updatedAt: "2026-09-08T10:00:00.000Z",
  });
  sep.tradeExpense.sellIn = [
    { channel: "Hyper Market", hierarchy: "A", customer: "Carrefour", article: "RKG Ghee 1L", originalPtt: 25, discountPtt: 22, uom: "PCS", suggestedQty: 1000, totalSpend: 3000, salesExp: 25000 },
    { channel: "Super Market", hierarchy: "B", customer: "Lulu", article: "RKG Ghee 500ml", originalPtt: 15, discountPtt: 13.5, uom: "PCS", suggestedQty: 500, totalSpend: 750, salesExp: 10000 },
  ];
  sep.display.selected = [
    { group: "Hyper Market", hierarchy: "National", code: "100001", name: "Lulu Hypermarket", channel: "Hyper Market", remark: "End Cap", startDate: "2026-09-01", tentativeDate: "2026-09-30", salesValue: 50000, displayAmount: 10000, actualSales: 0 },
    { group: "Hyper Market", hierarchy: "National", code: "100002", name: "Carrefour", channel: "Hyper Market", remark: "Standalone", startDate: "2026-09-01", tentativeDate: "2026-09-30", salesValue: 45000, displayAmount: 8000, actualSales: 0 },
  ];
  sep.incentive.summary = [{ customerCount: 5, plannedSale: 100000, incentiveType: "Customer Scheme", value: 10000, attachment: "" }];
  sep.incentive.details = [{ type: "Customer", summary: "Top Retailers", no: 5, incentiveType: "Customer Scheme", names: "Carrefour, Lulu" }];
  sep.summaryInputs = { salesBudget: 500000, salesPlanned: 420000, budgetEligibility: 70000, spendsEligibility: 65000, rebates: 5000, damages: 1000, others: 0, focSupport: 5000 };

  const aug: Lsp = structuredClone(sep);
  Object.assign(aug, { id: "LSP-AUG26-UAE-RKG", month: "Aug 2026", createdAt: "2026-08-03T08:00:00.000Z", approvedAt: "2026-08-09T10:00:00.000Z", updatedAt: "2026-08-09T10:00:00.000Z" });
  const jul: Lsp = structuredClone(sep);
  Object.assign(jul, { id: "LSP-JUL26-KSA-RKG", month: "Jul 2026", country: "KSA", createdAt: "2026-07-04T08:00:00.000Z", approvedAt: "2026-07-07T10:00:00.000Z", updatedAt: "2026-07-07T10:00:00.000Z" });
  const draft = emptyLsp({ month: "Oct 2026", country: "UAE", brand: "RKG", createdBy: "Brand Manager" });
  draft.id = "LSP-OCT26-UAE-RKG";

  return [draft, sep, aug, jul];
}

function loadLsps(): Lsp[] {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null");
    if (Array.isArray(saved) && saved.length) return saved;
  } catch {
    // fall through to seed data
  }
  return seedLsps();
}

function loadCurrentId(): string | null {
  try {
    return localStorage.getItem(CURRENT_KEY);
  } catch {
    return null;
  }
}

interface LspStore {
  lsps: Lsp[];
  role: LspRole;
  userName: string;
  /** The LSP the Trade Expense / Display / Incentive / Summary menu items open. */
  currentLspId: string | null;
  setCurrentLspId: (id: string | null) => void;
  getLsp: (id: string | undefined) => Lsp | undefined;
  createLsp: (fields: Pick<Lsp, "month" | "country" | "brand">) => Lsp;
  duplicateLsp: (source: Lsp, fields: Pick<Lsp, "month" | "country" | "brand">) => Lsp;
  updateLsp: (id: string, updater: (draft: Lsp) => void) => void;
  submitLsp: (id: string) => void;
  approveLsp: (id: string, comment: string) => void;
  returnLsp: (id: string, comment: string) => void;
  resetDemo: () => void;
}

const LspStoreContext = createContext<LspStore | null>(null);

export function LspStoreProvider({ children }: { children: ReactNode }) {
  const [lsps, setLsps] = useState<Lsp[]>(loadLsps);
  // Fixed until LSP roles exist in Frappe; the DGM approval screens are wired up but not reachable yet
  const role: LspRole = "Brand Manager";
  const [currentLspId, setCurrentLspIdState] = useState<string | null>(loadCurrentId);
  const { data: jhUser } = useCurrentJhUser();

  const userName =
    [jhUser?.first_name, jhUser?.last_name].filter(Boolean).join(" ") || "Brand Manager";

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(lsps));
    } catch {
      // storage unavailable; keep working in memory
    }
  }, [lsps]);

  const setCurrentLspId = useCallback((id: string | null) => {
    setCurrentLspIdState(id);
    try {
      if (id) localStorage.setItem(CURRENT_KEY, id);
      else localStorage.removeItem(CURRENT_KEY);
    } catch {
      // ignore
    }
  }, []);

  const updateLsp = useCallback((id: string, updater: (draft: Lsp) => void) => {
    setLsps((prev) =>
      prev.map((x) => {
        if (x.id !== id) return x;
        const draft = structuredClone(x);
        updater(draft);
        draft.updatedAt = new Date().toISOString();
        return draft;
      })
    );
  }, []);

  const store = useMemo<LspStore>(
    () => ({
      lsps,
      role,
      userName,
      currentLspId,
      setCurrentLspId,
      getLsp: (id) => lsps.find((x) => x.id === id),
      createLsp: (fields) => {
        const lsp = emptyLsp({ ...fields, createdBy: userName });
        setLsps((prev) => [lsp, ...prev]);
        setCurrentLspId(lsp.id);
        return lsp;
      },
      duplicateLsp: (source, fields) => {
        const now = new Date().toISOString();
        const copy: Lsp = {
          ...structuredClone(source),
          ...fields,
          id: newLspId(),
          status: "Draft",
          createdBy: userName,
          createdAt: now,
          updatedAt: now,
          approvedBy: "",
          approvedAt: "",
          approvalComment: "",
        };
        setLsps((prev) => [copy, ...prev]);
        setCurrentLspId(copy.id);
        return copy;
      },
      updateLsp,
      submitLsp: (id) =>
        updateLsp(id, (d) => {
          d.status = "Submitted";
          d.approvalComment = "";
        }),
      approveLsp: (id, comment) =>
        updateLsp(id, (d) => {
          d.status = "Approved";
          d.approvedBy = userName;
          d.approvedAt = new Date().toISOString();
          d.approvalComment = comment;
        }),
      returnLsp: (id, comment) =>
        updateLsp(id, (d) => {
          d.status = "Returned for Revision";
          d.approvalComment = comment;
        }),
      resetDemo: () => {
        const seeded = seedLsps();
        setLsps(seeded);
        setCurrentLspId(seeded[0].id);
      },
    }),
    [lsps, role, userName, currentLspId, setCurrentLspId, updateLsp]
  );

  return <LspStoreContext.Provider value={store}>{children}</LspStoreContext.Provider>;
}

export function useLspStore() {
  const ctx = useContext(LspStoreContext);
  if (!ctx) throw new Error("useLspStore must be used inside LspStoreProvider");
  return ctx;
}
