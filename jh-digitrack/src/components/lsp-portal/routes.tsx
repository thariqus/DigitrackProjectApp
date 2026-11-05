import { lazy } from "react";
import { Navigate, Route } from "react-router";

const LspPortal = lazy(() => import("."));
const LspLanding = lazy(() => import("./pages/Landing"));
const LspHome = lazy(() => import("./pages/Home"));
const NewLsp = lazy(() => import("./pages/NewLsp"));
const LspHistory = lazy(() => import("./pages/History"));
const Approvals = lazy(() => import("./pages/Approvals"));
const ApprovalDetail = lazy(() => import("./pages/ApprovalDetail"));
const LspEditor = lazy(() => import("./pages/LspEditor"));
const TradeExpense = lazy(() => import("./pages/TradeExpense"));
const Display = lazy(() => import("./pages/Display"));
const Incentive = lazy(() => import("./pages/Incentive"));
const Summary = lazy(() => import("./pages/Summary"));

/** LSP Portal route tree, mounted under `/jh-digitrack` in App.tsx. */
export const lspPortalRoutes = (
  <Route path="lsp-portal" element={<LspPortal />}>
    <Route index element={<LspLanding />} />
    <Route path="home" element={<LspHome />} />
    <Route path="new" element={<NewLsp />} />
    <Route path="history" element={<LspHistory />} />
    <Route path="approvals" element={<Approvals />} />
    <Route path="approvals/:lspId" element={<ApprovalDetail />} />
    <Route path="lsp/:lspId" element={<LspEditor />}>
      <Route index element={<Navigate to="trade" replace />} />
      <Route path="trade" element={<TradeExpense />} />
      <Route path="display" element={<Display />} />
      <Route path="incentive" element={<Incentive />} />
      <Route path="summary" element={<Summary />} />
    </Route>
  </Route>
);
