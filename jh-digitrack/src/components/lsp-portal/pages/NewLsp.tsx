import { useState } from "react";
import { Navigate, useNavigate } from "react-router";
import { toast } from "sonner";

import ConfirmationDialog from "@/components/ConfirmationDialog";
import { Button } from "@/components/ui/button";

import { BRANDS, COUNTRIES, LSP_BASE_PATH, MONTHS } from "../constants";
import { useLspStore } from "../store";
import { roleLandingPath } from "../utils";
import { FieldSelect, Notice, PageHeader, SectionCard } from "../components/shared";

export default function NewLsp() {
  const navigate = useNavigate();
  const { lsps, role, createLsp } = useLspStore();
  const [fields, setFields] = useState({ month: "Oct 2026", country: "UAE", brand: "RKG" });
  const [confirmDuplicate, setConfirmDuplicate] = useState(false);

  if (role !== "Brand Manager") return <Navigate to={roleLandingPath(role)} replace />;

  const create = () => {
    const lsp = createLsp(fields);
    toast.success("New draft LSP created.");
    navigate(`${LSP_BASE_PATH}/lsp/${lsp.id}/trade`);
  };

  const onCreate = () => {
    const openOne = lsps.some(
      (x) => x.month === fields.month && x.country === fields.country && x.brand === fields.brand && x.status !== "Approved"
    );
    if (openOne) setConfirmDuplicate(true);
    else create();
  };

  return (
    <div>
      <PageHeader title="New LSP" description="Select the month, country and brand. The new LSP starts in Draft status." />
      <SectionCard title="LSP details">
        <div className="grid gap-4 md:grid-cols-3">
          <FieldSelect label="Month *" value={fields.month} options={MONTHS} onChange={(month) => setFields((f) => ({ ...f, month }))} />
          <FieldSelect label="Country *" value={fields.country} options={COUNTRIES} onChange={(country) => setFields((f) => ({ ...f, country }))} />
          <FieldSelect label="Brand *" value={fields.brand} options={BRANDS} onChange={(brand) => setFields((f) => ({ ...f, brand }))} />
        </div>
        <div className="mt-5">
          <Notice>
            For a recurring promotion, use <b>History → ⋮ → Duplicate LSP</b>. The original approved LSP stays unchanged.
          </Notice>
        </div>
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="outline" onClick={() => navigate(`${LSP_BASE_PATH}/home`)}>Cancel</Button>
          <Button onClick={onCreate}>Create LSP</Button>
        </div>
      </SectionCard>

      <ConfirmationDialog
        open={confirmDuplicate}
        onOpenChange={setConfirmDuplicate}
        title="An open LSP already exists"
        message={`There is already a non-approved LSP for ${fields.month} / ${fields.country} / ${fields.brand}. Create another draft anyway?`}
        onConfirm={create}
      />
    </div>
  );
}
