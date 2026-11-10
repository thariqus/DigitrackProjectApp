import type { ReactNode } from "react";
import { useNavigate } from "react-router";
import { CheckCircle2, History, Plus } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

import { LSP_BASE_PATH } from "../constants";
import { useLspStore } from "../store";
import { formatDate, lspOpenPath } from "../utils";
import { EmptyRow, PageHeader, SectionCard, StatusBadge, TypeBadge, headClass } from "../components/shared";

function QuickCard({ icon, title, text, action }: { icon: ReactNode; title: string; text: string; action: ReactNode }) {
  return (
    <div className="flex flex-col justify-between gap-4 rounded-xl border border-[#dce5e7] bg-white p-5 shadow-sm">
      <div>
        <span className="flex h-10 w-10 items-center justify-center rounded-2xl border border-primary/20 bg-primary/15 text-primary ring-1 ring-primary/25">
          {icon}
        </span>
        <h3 className="mt-3 font-semibold text-gray-900">{title}</h3>
        <p className="mt-1 text-sm text-muted-foreground">{text}</p>
      </div>
      {action}
    </div>
  );
}

export default function LspHome() {
  const navigate = useNavigate();
  const { lsps, role, userName } = useLspStore();

  const recent = [...lsps].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 6);
  const counts = {
    draft: lsps.filter((x) => x.status === "Draft").length,
    submitted: lsps.filter((x) => x.status === "Submitted").length,
    returned: lsps.filter((x) => x.status === "Returned for Revision").length,
  };

  return (
    <div>
      <PageHeader
        title={`Welcome, ${userName}`}
        description="Create, review, approve and retrieve Local Sales Promotions from one place."
      />

      <div className="grid gap-4 md:grid-cols-3">
        <QuickCard
          icon={<Plus className="h-5 w-5" />}
          title="New LSP"
          text="Create a new monthly LSP for a region and brand."
          action={<Button onClick={() => navigate(`${LSP_BASE_PATH}/new`)}>Create LSP</Button>}
        />
        <QuickCard
          icon={<History className="h-5 w-5" />}
          title="History"
          text="Search, view, duplicate and export previous LSPs."
          action={<Button className="bg-(--lsp-gold) text-(--lsp-teal-2) hover:bg-(--lsp-gold)/85" onClick={() => navigate(`${LSP_BASE_PATH}/history`)}>View History</Button>}
        />
        <QuickCard
          icon={<CheckCircle2 className="h-5 w-5" />}
          title="Approval Status"
          text={`${counts.draft} draft · ${counts.submitted} awaiting DGM · ${counts.returned} returned for revision`}
          action={<Button variant="outline" onClick={() => navigate(`${LSP_BASE_PATH}/history`)}>Track Status</Button>}
        />
      </div>

      <SectionCard
        className="mt-5"
        title="Recent LSPs"
        actions={<Button variant="ghost" size="sm" onClick={() => navigate(`${LSP_BASE_PATH}/history`)}>View all</Button>}
      >
        <Table>
          <TableHeader>
            <TableRow>
              {["Month", "Region", "Brand", "Status", "Last Modified", ""].map((h) => (
                <TableHead key={h} className={headClass}>{h}</TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {recent.length ? (
              recent.map((x) => (
                <TableRow key={x.id}>
                  <TableCell>{x.month}</TableCell>
                  <TableCell>{x.country}</TableCell>
                  <TableCell>
                    <span className="flex items-center gap-1.5">
                      {x.brand} <TypeBadge type={x.type} />
                    </span>
                  </TableCell>
                  <TableCell><StatusBadge status={x.status} /></TableCell>
                  <TableCell>{formatDate(x.updatedAt)}</TableCell>
                  <TableCell className="text-right">
                    <Button size="sm" variant="outline" onClick={() => navigate(lspOpenPath(x, role))}>Open</Button>
                  </TableCell>
                </TableRow>
              ))
            ) : (
              <EmptyRow colSpan={6}>No LSPs yet.</EmptyRow>
            )}
          </TableBody>
        </Table>
      </SectionCard>
    </div>
  );
}
