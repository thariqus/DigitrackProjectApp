import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import { lspApi } from "./api";
import type { Lsp, LspRole, LspSummary, PortalContext } from "./types";

/**
 * Server state of the LSP Portal: the portal context (roles, dropdown values) and the
 * LSP list come from `jh_digitrack.api.lsp_portal`, which runs every change through the
 * Flow Engine flow `jh_lsp_approval`. Pages only talk to `useLspStore()` / `useLspDoc()`.
 */

const CURRENT_KEY = "jh_lsp_portal_current_v2";
const ROLE_KEY = "jh_lsp_portal_role_v2";

export const lspKeys = {
  context: ["lsp-portal", "context"] as const,
  list: ["lsp-portal", "list"] as const,
  doc: (id: string) => ["lsp-portal", "doc", id] as const,
  customers: (country: string) => ["lsp-portal", "customers", country] as const,
  articles: (country: string, brand: string) => ["lsp-portal", "articles", country, brand] as const,
};

function readStorage(key: string) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string | null) {
  try {
    if (value) localStorage.setItem(key, value);
    else localStorage.removeItem(key);
  } catch {
    // storage unavailable; the choice only lasts for this visit
  }
}

interface LspStore {
  context: PortalContext;
  lsps: LspSummary[];
  /** Portal views the user may switch between (both for users with both LSP roles). */
  roles: LspRole[];
  role: LspRole;
  setRole: (role: LspRole) => void;
  userName: string;
  /** The LSP the Trade Expense / Display / Incentive / Summary menu items open. */
  currentLspId: string | null;
  setCurrentLspId: (id: string | null) => void;
  getLsp: (id: string | undefined) => LspSummary | undefined;
  /** Starts the flow (optionally copying `source`); returns the new LSP's name. */
  createLsp: (fields: { monthDate: string; country: string; brand: string }, source?: string) => Promise<string>;
  /** Starts a Mid-Month Addition to an approved LSP; returns its name. */
  createMidMonth: (parent: string) => Promise<string>;
  saveLsp: (lsp: Lsp) => Promise<void>;
  submitLsp: (lsp: Lsp) => Promise<string | undefined>;
  cancelLsp: (id: string, comment: string) => Promise<string | undefined>;
  approveLsp: (id: string, comment: string) => Promise<string | undefined>;
  returnLsp: (id: string, comment: string) => Promise<string | undefined>;
  refresh: () => Promise<void>;
}

const LspStoreContext = createContext<LspStore | null>(null);

function rolesOf(context: PortalContext): LspRole[] {
  const roles: LspRole[] = [];
  if (context.isBrandManager) roles.push("Brand Manager");
  if (context.isDgm) roles.push("DGM");
  if (context.isSupport) roles.push("Support");
  return roles;
}

function StoreProvider({ context, lsps, children }: { context: PortalContext; lsps: LspSummary[]; children: ReactNode }) {
  const queryClient = useQueryClient();
  const roles = useMemo(() => rolesOf(context), [context]);
  const [preferredRole, setPreferredRole] = useState(() => readStorage(ROLE_KEY) as LspRole | null);
  const role: LspRole = preferredRole && roles.includes(preferredRole) ? preferredRole : roles[0] ?? "Brand Manager";
  const [currentLspId, setCurrentLspIdState] = useState<string | null>(() => readStorage(CURRENT_KEY));

  const setCurrentLspId = useCallback((id: string | null) => {
    setCurrentLspIdState(id);
    writeStorage(CURRENT_KEY, id);
  }, []);

  const setRole = useCallback((next: LspRole) => {
    setPreferredRole(next);
    writeStorage(ROLE_KEY, next);
  }, []);

  /** After a flow action: the list and that LSP changed on the server. */
  const invalidate = useCallback(
    async (id?: string) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: lspKeys.list }),
        id ? queryClient.invalidateQueries({ queryKey: lspKeys.doc(id) }) : undefined,
      ]);
    },
    [queryClient]
  );

  const store = useMemo<LspStore>(
    () => ({
      context,
      lsps,
      roles,
      role,
      setRole,
      userName: context.fullName,
      currentLspId,
      setCurrentLspId,
      getLsp: (id) => lsps.find((x) => x.id === id),
      createLsp: async (fields, source) => {
        const name = await lspApi.createLsp(fields, source);
        await invalidate();
        setCurrentLspId(name);
        return name;
      },
      createMidMonth: async (parent) => {
        const name = await lspApi.createMidMonth(parent);
        await invalidate(parent);
        setCurrentLspId(name);
        return name;
      },
      saveLsp: async (lsp) => {
        await lspApi.saveLsp(lsp);
      },
      submitLsp: async (lsp) => {
        const res = await lspApi.submitLsp(lsp);
        await invalidate(lsp.id);
        return res.message;
      },
      cancelLsp: async (id, comment) => {
        const res = await lspApi.cancelLsp(id, comment);
        await invalidate(id);
        return res.message;
      },
      approveLsp: async (id, comment) => {
        const res = await lspApi.approveLsp(id, comment);
        await invalidate(id);
        return res.message;
      },
      returnLsp: async (id, comment) => {
        const res = await lspApi.returnLsp(id, comment);
        await invalidate(id);
        return res.message;
      },
      refresh: () => invalidate(),
    }),
    [context, lsps, roles, role, setRole, currentLspId, setCurrentLspId, invalidate]
  );

  return <LspStoreContext.Provider value={store}>{children}</LspStoreContext.Provider>;
}

/** Loads the portal context and the LSP list, then provides the store. */
export function LspStoreProvider({ children }: { children: ReactNode }) {
  const contextQuery = useQuery({ queryKey: lspKeys.context, queryFn: lspApi.getContext, staleTime: 5 * 60_000 });
  const listQuery = useQuery({ queryKey: lspKeys.list, queryFn: lspApi.listLsps, refetchOnWindowFocus: true });

  if (contextQuery.isLoading || listQuery.isLoading) {
    return <div className="p-8 text-center text-sm text-muted-foreground">Loading LSP Portal...</div>;
  }
  if (!contextQuery.data || !listQuery.data) {
    return (
      <div className="p-8 text-center text-sm text-muted-foreground">
        The LSP Portal could not be loaded. The LSP approval flow may not be set up on this site.
      </div>
    );
  }
  return (
    <StoreProvider context={contextQuery.data} lsps={listQuery.data}>
      {children}
    </StoreProvider>
  );
}

export function useLspStore() {
  const ctx = useContext(LspStoreContext);
  if (!ctx) throw new Error("useLspStore must be used inside LspStoreProvider");
  return ctx;
}

/** The LSP Customer master for one country (Channel / Hierarchy / Customer dropdowns). */
export function useLspCustomers(country: string) {
  return useQuery({
    queryKey: lspKeys.customers(country),
    queryFn: () => lspApi.getCustomers(country),
    enabled: Boolean(country),
    staleTime: 5 * 60_000,
  });
}

/** The brand's articles of one region in the LSP PTT Cost master (Article dropdowns and Original PTT / Cost per UOM). */
export function useLspArticles(country: string, brand: string) {
  return useQuery({
    queryKey: lspKeys.articles(country, brand),
    queryFn: () => lspApi.getArticles(country, brand),
    enabled: Boolean(country && brand),
    staleTime: 5 * 60_000,
  });
}

/** One LSP with all its tables (the Brand Manager's saved draft included). */
export function useLspDoc(id: string | undefined) {
  return useQuery({
    queryKey: lspKeys.doc(id ?? ""),
    queryFn: () => lspApi.getLsp(id as string),
    enabled: Boolean(id) && id !== "none",
    retry: false,
  });
}
