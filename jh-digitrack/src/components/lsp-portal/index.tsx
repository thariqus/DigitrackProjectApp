import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ComponentType,
} from "react";
import { Navigate, Outlet, useLocation, useNavigate } from "react-router";
import {
  CircleCheckBig,
  ClipboardList,
  Database,
  ExternalLink,
  Gift,
  History,
  House,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Presentation,
  RefreshCw,
  Table2,
} from "lucide-react";

import { useHasLspPortalRole } from "@/hooks/userrole";
import { cn } from "@/lib/utils";

import stratexLogo from "./assets/stratex-logo.jpg";
import { LSP_BASE_PATH } from "./constants";
import { roleLandingPath } from "./utils";
import { LspStoreProvider, useLspStore } from "./store";
import { StatusBadge, TypeBadge } from "./components/shared";
import type { LspRole } from "./types";

interface NavItem {
  path: string;
  label: string;
  title: string;
  icon: ComponentType<{ className?: string }>;
  /** Step items open an editor step of the current LSP. */
  step?: boolean;
}

/** Editor steps of the current LSP (read-only for anyone but the Brand Manager preparing it). */
const STEPS: NavItem[] = [
  { path: "trade", label: "Trade Expense", title: "Trade Expense", icon: Table2, step: true },
  { path: "display", label: "Display", title: "Display", icon: Presentation, step: true },
  { path: "incentive", label: "Incentive", title: "Incentive", icon: Gift, step: true },
  { path: "summary", label: "Summary", title: "LSP Summary", icon: ClipboardList, step: true },
];

const NAV: Record<LspRole, NavItem[]> = {
  "Brand Manager": [
    { path: "home", label: "Home", title: "LSP Portal", icon: House },
    { path: "new", label: "New LSP", title: "Create New LSP", icon: Plus },
    ...STEPS,
    { path: "history", label: "History", title: "LSP History", icon: History },
  ],
  DGM: [
    { path: "approvals", label: "My Approvals", title: "My Approvals", icon: CircleCheckBig },
    { path: "history", label: "History", title: "LSP History", icon: History },
  ],
  // Every LSP read-only (the steps open the LSP last viewed), and the master data in ERP
  Support: [{ path: "history", label: "All LSPs", title: "LSP History", icon: History }, ...STEPS],
};

/** LSP masters and settings, maintained by LSP Support in the ERP desk (opens in a new tab). */
const MASTER_LINKS = [
  { label: "Master Upload", doctype: "lsp-master-upload" },
  { label: "Customers", doctype: "lsp-customer" },
  { label: "Prices (PTT & Cost)", doctype: "lsp-ptt-cost" },
  { label: "Targets", doctype: "lsp-target" },
  { label: "Brands", doctype: "lsp-brand" },
  { label: "Regions", doctype: "lsp-region" },
  { label: "Distributors", doctype: "lsp-distributor" },
  { label: "Settings", doctype: "lsp-settings" },
];

/**
 * Height left in the viewport below the DigiTrack header, so the portal fits the
 * screen and only its content pane scrolls (the sidebar never moves).
 */
function useViewportFill() {
  const ref = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState<number>();

  useLayoutEffect(() => {
    const measure = () => {
      if (!ref.current) return;
      const top = ref.current.getBoundingClientRect().top + window.scrollY;
      setHeight(window.innerHeight - top);
    };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, []);

  return { ref, height };
}

const SIDEBAR_KEY = "jh_lsp_portal_sidebar_collapsed_v1";

function loadCollapsed() {
  try {
    return localStorage.getItem(SIDEBAR_KEY) === "1";
  } catch {
    return false;
  }
}

function LspShell() {
  const { lsps, role, roles, setRole, refresh, currentLspId, getLsp } =
    useLspStore();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [refreshing, setRefreshing] = useState(false);
  const [collapsed, setCollapsed] = useState(loadCollapsed);

  const toggleSidebar = () =>
    setCollapsed((prev) => {
      try {
        localStorage.setItem(SIDEBAR_KEY, prev ? "0" : "1");
      } catch {
        // ignore; the toggle still works for this visit
      }
      return !prev;
    });
  const { ref: shellRef, height } = useViewportFill();
  const contentRef = useRef<HTMLDivElement>(null);

  const [section, routeId, step] = pathname
    .slice(LSP_BASE_PATH.length + 1)
    .split("/");
  const activePath = section === "lsp" ? step : section;
  const items = NAV[role];

  useEffect(() => {
    contentRef.current?.scrollTo({ top: 0 });
  }, [pathname]);

  // Fall back to the latest LSP waiting on this user's Prepare task so the step items work on the first visit
  const currentLsp =
    getLsp(currentLspId ?? undefined) ?? lsps.find((x) => x.task?.canEdit);

  const routeLsp =
    section === "lsp" || section === "approvals" ? getLsp(routeId) : undefined;
  const pageTitle =
    section === "approvals" && routeId
      ? "LSP Approval"
      : (items.find((i) => i.path === activePath)?.title ?? "LSP Portal");

  const open = (item: NavItem) =>
    navigate(
      item.step
        ? `${LSP_BASE_PATH}/lsp/${currentLsp?.id ?? "none"}/${item.path}`
        : `${LSP_BASE_PATH}/${item.path}`,
    );

  const navButton = (item: NavItem, compact = false) => {
    const Icon = item.icon;
    const active = activePath === item.path;
    return (
      <button
        key={item.path}
        type="button"
        onClick={() => open(item)}
        className={cn(
          "relative flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-left text-sm font-medium whitespace-nowrap transition-colors",
          active
            ? "bg-(--lsp-gold) font-semibold text-(--lsp-teal-2) shadow-sm"
            : "text-white/85 hover:bg-white/10 hover:text-white",
          !compact && "w-full",
        )}
      >
        <Icon className="h-4 w-4 shrink-0" />
        {item.label}
      </button>
    );
  };

  return (
    <div
      ref={shellRef}
      style={
        {
          "--lsp-height": height ? `${height}px` : "100vh",
          // Jaleel Stratex palette, scoped to the portal
          "--primary": "#174b57",
          "--primary-foreground": "#ffffff",
          "--ring": "#2e6975",
          "--lsp-teal-2": "#0f3540",
          "--lsp-gold": "#b8ae7c",
          "--lsp-gold-soft": "#eee9d8",
        } as CSSProperties
      }
      className="-mx-4 flex flex-col bg-[#f5f8f9] md:h-(--lsp-height) md:flex-row md:overflow-hidden lg:-mx-8"
    >
      {/* Sidebar */}
      {/* The aside stretches with the content; the inner panel stays pinned while the page scrolls */}
      <aside
        className={cn(
          "bg-linear-to-b from-[#174b57] to-(--lsp-teal-2) transition-[width] duration-300 ease-out md:shrink-0 md:overflow-hidden",
          collapsed ? "md:w-0" : "md:w-60",
        )}
      >
        <div className="flex flex-col md:h-full md:w-60">
          <div className="border-b border-white/10 px-4 py-5">
            <div className="rounded-xl bg-white px-4 py-3 shadow-sm">
              <img
                src={stratexLogo}
                alt="Jaleel Stratex"
                className="mx-auto h-10 w-auto object-contain"
              />
            </div>
          </div>

          <nav className="hidden flex-col gap-1.5 p-3 md:flex">
            {items.map((i) => navButton(i))}
          </nav>
          {role === "Support" && (
            <div className="hidden px-3 pb-3 md:block">
              <div className="mb-1.5 flex items-center gap-2 px-3 text-[11px] font-bold tracking-wider text-white/55 uppercase">
                <Database className="h-3.5 w-3.5" /> Master Data
              </div>
              <div className="flex flex-col gap-0.5">
                {MASTER_LINKS.map((m) => (
                  // The masters are ERP desk forms, outside the portal
                  <a
                    key={m.doctype}
                    href={`/app/${m.doctype}`}
                    target="_blank"
                    rel="noreferrer"
                    className="flex items-center justify-between rounded-lg px-3 py-1.5 text-sm text-white/80 transition-colors hover:bg-white/10 hover:text-white"
                  >
                    {m.label}
                    <ExternalLink className="h-3 w-3 opacity-60" />
                  </a>
                ))}
              </div>
            </div>
          )}
          <nav className="flex gap-1 overflow-x-auto p-2 md:hidden">
            {items.map((i) => navButton(i, true))}
          </nav>

          <div className="mt-auto hidden border-t border-white/10 px-4 py-4 md:block">
            <button
              type="button"
              disabled={refreshing}
              onClick={async () => {
                setRefreshing(true);
                await refresh().finally(() => setRefreshing(false));
              }}
              className="flex items-center gap-2 text-sm text-white/75 transition-colors hover:text-white"
            >
              <RefreshCw
                className={cn("h-3.5 w-3.5", refreshing && "animate-spin")}
              />{" "}
              Refresh
            </button>
          </div>
        </div>
      </aside>

      {/* Main area */}
      <div ref={contentRef} className="min-w-0 flex-1 md:overflow-y-auto">
        <header className="flex flex-col gap-3 border-b border-[#dce5e7] bg-white px-6 py-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={toggleSidebar}
              title={collapsed ? "Show menu" : "Hide menu"}
              aria-label={collapsed ? "Show menu" : "Hide menu"}
              className="hidden h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#dce5e7] text-gray-600 transition-colors hover:bg-[#eaf3f6] hover:text-primary md:flex"
            >
              {collapsed ? (
                <PanelLeftOpen className="h-5 w-5" />
              ) : (
                <PanelLeftClose className="h-5 w-5" />
              )}
            </button>
            <div>
              <div className="text-xs font-bold tracking-wider text-[#6c7b80] uppercase">
                Local Sales Promotion
              </div>
              <h1 className="mt-1 text-2xl font-bold text-(--lsp-teal-2)">
                {pageTitle}
              </h1>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {roles.length > 1 && (
              <div className="flex rounded-lg border border-[#dce5e7] bg-[#eef3f4] p-0.5 text-xs font-semibold">
                {roles.map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => {
                      setRole(r);
                      navigate(roleLandingPath(r));
                    }}
                    className={cn(
                      "rounded-md px-3 py-1.5 transition-colors",
                      r === role
                        ? "bg-white text-primary shadow-sm"
                        : "text-gray-600 hover:text-gray-900",
                    )}
                  >
                    {r}
                  </button>
                ))}
              </div>
            )}
            {routeLsp && (
              <div className="flex items-center gap-2 rounded-lg border border-primary/20 bg-primary/5 px-3 py-2 text-xs font-bold text-primary">
                {routeLsp.month} | {routeLsp.country} | {routeLsp.brand}
                <TypeBadge type={routeLsp.type} />
                <StatusBadge status={routeLsp.status} />
              </div>
            )}
          </div>
        </header>

        <div className="p-6">
          <Outlet />
        </div>
      </div>
    </div>
  );
}

export default function LspPortal() {
  const { data: lspPortalRole, isLoading } = useHasLspPortalRole();

  if (isLoading) {
    return <div>Loading...</div>;
  }

  if (!lspPortalRole?.message?.has_access) {
    return <Navigate to="/jh-digitrack/dashboard" replace />;
  }

  return (
    <LspStoreProvider>
      <LspShell />
    </LspStoreProvider>
  );
}
