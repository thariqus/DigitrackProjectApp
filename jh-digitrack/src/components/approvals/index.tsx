import { useState } from "react";
import { useSearchParams } from "react-router";
import { Download, Inbox, PenLine, Plus, Send, Workflow } from "lucide-react";
import { toast } from "sonner";

import { NoAccess } from "@/components/NoAccess";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { downloadApprovals, useApprovalCounts, useMyRequests, useParticipation } from "@/hooks/adhoc";
import { useHasDigiSignRole } from "@/hooks/userrole";
import type { AdhocRequest, ParticipationScope } from "@/types/adhoc";
import { errorMessage } from "@/utils/server-message";

import { MySignatureDialog } from "./MySignatureDialog";
import { RequestDetail } from "./RequestDetail";
import { RequestForm } from "./RequestForm";
import { MY_REQUEST_COLUMNS, PARTICIPATION_COLUMNS, RequestList } from "./RequestList";

type View = "participation" | "mine";
const ALL = "all";
const STATUSES = ["Pending", "Approved", "Rejected", "Cancelled"];

/**
 * DigiSign (ad-hoc approvals). Participation: requests waiting on me (or all I am part of).
 * My Requests: what I raised. The selected request opens in a side panel (?request=ID).
 */
const DigiSign = () => {
  const [params, setParams] = useSearchParams();
  const view: View = params.get("view") === "mine" ? "mine" : "participation";
  const selected = params.get("request");
  const [scope, setScope] = useState<ParticipationScope>("pending");
  const [status, setStatus] = useState(ALL);
  const [signatureOpen, setSignatureOpen] = useState(false);
  const [form, setForm] = useState<{ open: boolean; request?: AdhocRequest | null }>({ open: false });

  const counts = useApprovalCounts();
  const participation = useParticipation(scope);
  const mine = useMyRequests(status === ALL ? "" : status);
  const list = view === "mine" ? mine : participation;

  const setParam = (key: string, value: string | null) =>
    setParams((p) => {
      if (value) p.set(key, value);
      else p.delete(key);
      return p;
    }, { replace: true });

  const download = () => {
    const filters = view === "mine" ? { scope: "mine", status: status === ALL ? "" : status } : { scope };
    downloadApprovals(filters).catch((e) => toast.error(errorMessage(e, "Could not download the approvals.")));
  };

  const tabs: { id: View; label: string; icon: typeof Inbox; badge?: number }[] = [
    { id: "participation", label: "Participation", icon: Inbox, badge: counts.data?.awaiting_me },
    { id: "mine", label: "My Requests", icon: Send, badge: counts.data?.my_open },
  ];

  return (
    <div className="flex flex-col gap-3 py-4 [contain:inline-size] lg:h-[calc(100dvh-6rem)]">
      <div className="flex shrink-0 flex-col gap-3 md:flex-row md:items-end md:justify-between">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight">
            <Workflow className="h-6 w-6 text-primary" />
            DigiSign
          </h1>
          <p className="text-sm text-muted-foreground">Raise a request, choose who approves it, and track every decision.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" onClick={() => setSignatureOpen(true)}>
            <PenLine className="h-4 w-4" /> My signature
          </Button>
          <Button className="bg-[#972e26] text-white hover:bg-[#972e26]/90" onClick={() => setForm({ open: true, request: null })}>
            <Plus className="h-4 w-4" /> New Request
          </Button>
        </div>
      </div>

      {/* Form-style tabs, as on a Frappe document (e.g. User): left-aligned, underlined when active. */}
      <div className="flex shrink-0 gap-1 border-b" role="tablist">
        {tabs.map(({ id, label, icon: Icon, badge }) => (
          <button key={id} role="tab" aria-selected={view === id}
            onClick={() => setParams((p) => { p.set("view", id); p.delete("request"); return p; }, { replace: true })}
            className={cn(
              "-mb-px flex items-center gap-1.5 border-b-2 px-3 py-2 text-sm transition-colors",
              view === id ? "border-[#972e26] font-medium text-foreground" : "border-transparent text-slate-500 hover:text-slate-900",
            )}>
            <Icon className="h-4 w-4" />
            {label}
            {!!badge && <span className="rounded-full bg-[#972e26] px-1.5 text-[11px] leading-4 text-white">{badge}</span>}
          </button>
        ))}
      </div>

      <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border">
        <div className="flex shrink-0 flex-wrap items-center gap-2 border-b p-2">
          {view === "participation" ? (
            <Select value={scope} onValueChange={(v) => setScope(v as ParticipationScope)}>
              <SelectTrigger className="h-8 w-48" aria-label="Show"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="pending">Awaiting my action</SelectItem>
                <SelectItem value="all">All I am part of</SelectItem>
              </SelectContent>
            </Select>
          ) : (
            <Select value={status} onValueChange={setStatus}>
              <SelectTrigger className="h-8 w-40" aria-label="Status"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>All statuses</SelectItem>
                {STATUSES.map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}
              </SelectContent>
            </Select>
          )}
          <span className="text-xs text-muted-foreground">{list.data?.length ?? 0} requests</span>
          <Button variant="outline" size="sm" className="ml-auto" onClick={download} disabled={!list.data?.length}>
            <Download className="h-4 w-4" /> Download
          </Button>
        </div>
        <RequestList
          rows={list.data ?? []}
          columns={view === "mine" ? MY_REQUEST_COLUMNS : PARTICIPATION_COLUMNS}
          loading={list.isLoading}
          selected={selected}
          onSelect={(name) => setParam("request", name)}
          emptyText={view === "mine" ? "You have not raised any requests yet." : scope === "pending" ? "Nothing is waiting for your approval." : "You are not an approver on any request."}
        />
      </div>

      <Sheet open={!!selected} onOpenChange={(open) => !open && setParam("request", null)}>
        <SheetContent className="w-full gap-0 p-0 sm:max-w-5xl" aria-describedby={undefined}>
          <SheetTitle className="sr-only">Request {selected}</SheetTitle>
          {selected && (
            <RequestDetail
              key={selected}
              name={selected}
              onClose={() => setParam("request", null)}
              onResubmit={(request) => setForm({ open: true, request })}
            />
          )}
        </SheetContent>
      </Sheet>

      <MySignatureDialog open={signatureOpen} onOpenChange={setSignatureOpen} />
      <RequestForm
        open={form.open}
        request={form.request}
        onOpenChange={(open) => setForm((f) => ({ ...f, open }))}
        onSaved={(name) => setParams((p) => { p.set("view", "mine"); p.set("request", name); return p; }, { replace: true })}
      />
    </div>
  );
};

/** DigiSign opens only for people with the JH Digi Sign role; the server checks it on every call too. */
const Approvals = () => {
  const { data: access, isLoading } = useHasDigiSignRole();
  if (isLoading) return null;
  return access?.message?.has_access ? <DigiSign /> : <NoAccess module="DigiSign" />;
};

export default Approvals;
