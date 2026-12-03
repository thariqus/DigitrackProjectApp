import { Navigate, useNavigate } from "react-router";

import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";

import { LSP_BASE_PATH } from "../constants";
import { useLspStore } from "../store";
import { fmt, formatDate, pct, roleLandingPath } from "../utils";
import { EmptyRow, PageHeader, SectionCard, TypeBadge, headClass, numClass } from "../components/shared";

export default function Approvals() {
  const navigate = useNavigate();
  const { lsps, role } = useLspStore();

  if (role !== "DGM") return <Navigate to={roleLandingPath(role)} replace />;

  // Waiting on the flow's DGM Approval step (the shared DGM queue, or claimed by a DGM)
  const rows = lsps
    .filter((x) => x.task?.step === "dgm_review")
    .sort((a, b) => (a.task?.dueOn ?? "").localeCompare(b.task?.dueOn ?? ""));

  return (
    <div>
      <PageHeader
        title="DGM Approval Queue"
        description="Review submitted LSPs, then approve them or return them to the Brand Manager for revision."
      />
      <SectionCard>
        <Table>
          <TableHeader>
            <TableRow>
              {["Month", "Region", "Brand", "Submitted By", "Submitted", "Due", "With", "Total Budget", "Total Sales Planned", "Total LSP Spend", "Total % Spend", ""].map((h, i) => (
                <TableHead key={h} className={cn(headClass, i >= 7 && i <= 10 && "text-right")}>{h}</TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.length ? (
              rows.map((x) => (
                <TableRow key={x.id}>
                  <TableCell>{x.month}</TableCell>
                  <TableCell>{x.country}</TableCell>
                  <TableCell>
                    <span className="flex items-center gap-1.5">
                      {x.brand} <TypeBadge type={x.type} />
                    </span>
                  </TableCell>
                  <TableCell>{x.createdBy}</TableCell>
                  <TableCell>{formatDate(x.submittedAt)}</TableCell>
                  <TableCell className={cn(x.task?.slaStatus === "Breached" && "font-semibold text-red-600")}>
                    {x.task?.dueOn ? formatDate(x.task.dueOn) : "-"}
                  </TableCell>
                  <TableCell>{x.task?.assignedToName ?? "DGM queue"}</TableCell>
                  <TableCell className={numClass}>{x.salesBudget ? fmt(x.salesBudget) : "-"}</TableCell>
                  <TableCell className={numClass}>{x.salesPlanned ? fmt(x.salesPlanned) : "-"}</TableCell>
                  <TableCell className={numClass}>{fmt(x.lspSpend)}</TableCell>
                  <TableCell className={numClass} title="Total LSP Spend / Total Sales Planned">
                    {x.salesPlanned ? `${fmt(pct(x.lspSpend, x.salesPlanned))}%` : "-"}
                  </TableCell>
                  <TableCell className="text-right">
                    <Button size="sm" variant={x.task?.canReview ? "default" : "outline"} onClick={() => navigate(`${LSP_BASE_PATH}/approvals/${x.id}`)}>
                      {x.task?.canReview ? "Review" : "View"}
                    </Button>
                  </TableCell>
                </TableRow>
              ))
            ) : (
              <EmptyRow colSpan={12}>No LSPs are waiting for approval.</EmptyRow>
            )}
          </TableBody>
        </Table>
      </SectionCard>
    </div>
  );
}
