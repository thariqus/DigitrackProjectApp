import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ComponentType } from "react";
import { Navigate, Outlet, useLocation, useNavigate } from "react-router";
import {
  CircleCheckBig,
  ClipboardList,
  Gift,
  History,
  House,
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
import { StatusBadge } from "./components/shared";
import type { LspRole } from "./types";

interface NavItem {
  path: string;
  label: string;
  title: string;
  icon: ComponentType<{ className?: string }>;
  /** Step items open an editor step of the current LSP. */
  step?: boolean;
}

const NAV: Record<LspRole, NavItem[]> = {
  "Brand Manager": [
    { path: "home", label: "Home", title: "LSP Portal", icon: House },
    { path: "new", label: "New LSP", title: "Create New LSP", icon: Plus },
    {
      path: "trade",
      label: "Trade Expense",
      title: "Trade Expense",
      icon: Table2,
      step: true,
    },
    {
      path: "display",
      label: "Display",
      title: "Display",
      icon: Presentation,
      step: true,
    },
    {
      path: "incentive",
      label: "Incentive",
      title: "Incentive",
      icon: Gift,
      step: true,
    },
    {
      path: "summary",
      label: "Summary",
      title: "LSP Summary",
      icon: ClipboardList,
      step: true,
    },
    { path: "history", label: "History", title: "LSP History", icon: History },
  ],
  DGM: [
    {
      path: "approvals",
      label: "My Approvals",
      title: "My Approvals",
      icon: CircleCheckBig,
    },
    { path: "history", label: "History", title: "LSP History", icon: History },
  ],
};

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

function LspShell() {
  const { lsps, role, roles, setRole, refresh, currentLspId, getLsp } = useLspStore();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [refreshing, setRefreshing] = useState(false);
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
            ? "bg-primary/10 font-semibold text-primary before:absolute before:inset-y-2 before:left-0 before:w-1 before:rounded-r before:bg-primary"
            : "text-gray-600 hover:bg-rose-50 hover:text-gray-900",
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
      style={{ "--lsp-height": height ? `${height}px` : "100vh" } as CSSProperties}
      className="-mx-4 flex flex-col bg-rose-50/40 md:h-(--lsp-height) md:flex-row md:overflow-hidden lg:-mx-8"
    >
      {/* Sidebar */}
      {/* The aside stretches with the content; the inner panel stays pinned while the page scrolls */}
      <aside className="border-rose-100 bg-white md:w-60 md:shrink-0 md:border-r">
        <div className="flex flex-col md:h-full">
          <div className="border-b border-rose-100 px-4 py-5">
            <img
              src={stratexLogo}
              alt="Jaleel Stratex"
              className="mx-auto h-12 w-auto object-contain"
            />
          </div>

          <nav className="hidden flex-col gap-1.5 p-3 md:flex">
            {items.map((i) => navButton(i))}
          </nav>
          <nav className="flex gap-1 overflow-x-auto p-2 md:hidden">
            {items.map((i) => navButton(i, true))}
          </nav>

          <div className="mt-auto hidden border-t border-rose-100 px-4 py-4 md:block">
            <button
              type="button"
              disabled={refreshing}
              onClick={async () => {
                setRefreshing(true);
                await refresh().finally(() => setRefreshing(false));
              }}
              className="flex items-center gap-2 text-sm text-muted-foreground transition-colors hover:text-primary"
            >
              <RefreshCw className={cn("h-3.5 w-3.5", refreshing && "animate-spin")} /> Refresh
            </button>
          </div>
        </div>
      </aside>

      {/* Main area */}
      <div ref={contentRef} className="min-w-0 flex-1 md:overflow-y-auto">
        <header className="flex flex-col gap-3 border-b border-rose-100 bg-white px-6 py-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <div className="text-xs font-bold tracking-wider text-primary/70 uppercase">
              Local Sales Promotion
            </div>
            <h1 className="mt-1 text-2xl font-bold text-gray-900">
              {pageTitle}
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {roles.length > 1 && (
              <div className="flex rounded-lg border border-rose-100 bg-rose-50/60 p-0.5 text-xs font-semibold">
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
                      r === role ? "bg-white text-primary shadow-sm" : "text-gray-600 hover:text-gray-900",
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
