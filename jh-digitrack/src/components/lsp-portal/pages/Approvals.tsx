import { Navigate, useNavigate } from "react-router";

import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";

import { LSP_BASE_PATH } from "../constants";
import { useLspStore } from "../store";
import { fmt, formatDate, roleLandingPath, totalLspSpend } from "../utils";
import { EmptyRow, PageHeader, SectionCard, headClass, numClass } from "../components/shared";

export default function Approvals() {
  const navigate = useNavigate();
  const { lsps, role } = useLspStore();

  if (role !== "DGM") return <Navigate to={roleLandingPath(role)} replace />;

  const rows = lsps.filter((x) => x.status === "Submitted").sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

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
              {["Month", "Country", "Brand", "Submitted By", "Submitted", "Total LSP Spend", ""].map((h, i) => (
                <TableHead key={h} className={cn(headClass, i === 5 && "text-right")}>{h}</TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.length ? (
              rows.map((x) => (
                <TableRow key={x.id}>
                  <TableCell>{x.month}</TableCell>
                  <TableCell>{x.country}</TableCell>
                  <TableCell>{x.brand}</TableCell>
                  <TableCell>{x.createdBy}</TableCell>
                  <TableCell>{formatDate(x.updatedAt)}</TableCell>
                  <TableCell className={numClass}>{fmt(totalLspSpend(x))}</TableCell>
                  <TableCell className="text-right">
                    <Button size="sm" onClick={() => navigate(`${LSP_BASE_PATH}/approvals/${x.id}`)}>Review</Button>
                  </TableCell>
                </TableRow>
              ))
            ) : (
              <EmptyRow colSpan={7}>No LSPs are waiting for approval.</EmptyRow>
            )}
          </TableBody>
        </Table>
      </SectionCard>
    </div>
  );
}
