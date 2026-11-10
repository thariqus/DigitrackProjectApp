import { useMemo, useState } from "react";
import { Navigate, useNavigate } from "react-router";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";

import { notifyError } from "../api";
import { BEGINNING_OF_MONTH, LSP_BASE_PATH, OPEN_STATUSES } from "../constants";
import { useLspStore } from "../store";
import { lspOpenPath, monthOption, planningMonths, roleLandingPath } from "../utils";
import { FieldSelect, Notice, PageHeader, SectionCard } from "../components/shared";

export default function NewLsp() {
  const navigate = useNavigate();
  const { lsps, role, context, createLsp } = useLspStore();
  const months = useMemo(planningMonths, []);
  const [fields, setFields] = useState(() => ({
    month: monthOption(1).label,
    country: context.countries[0] ?? "",
    brand: context.brands[0] ?? "",
  }));
  const [creating, setCreating] = useState(false);

  if (role !== "Brand Manager") return <Navigate to={roleLandingPath(role)} replace />;

  const monthDate = months.find((m) => m.label === fields.month)?.value ?? "";
  // One open Beginning of Month LSP per Month / Region / Brand; once approved, new promotions are Mid-Month Additions
  const sameKey = lsps.filter(
    (x) => x.monthDate === monthDate && x.country === fields.country && x.brand === fields.brand && x.type === BEGINNING_OF_MONTH
  );
  const openOne = sameKey.find((x) => OPEN_STATUSES.includes(x.status));
  const approvedOne = sameKey.find((x) => x.status === "Approved");

  const create = async () => {
    setCreating(true);
    try {
      const name = await createLsp({ monthDate, country: fields.country, brand: fields.brand });
      toast.success(`Draft LSP ${name} created.`);
      navigate(`${LSP_BASE_PATH}/lsp/${name}/trade`);
    } catch (error) {
      notifyError(error, "The LSP could not be created.");
    } finally {
      setCreating(false);
    }
  };

  const missing = !monthDate || !fields.country || !fields.brand;

  return (
    <div>
      <PageHeader title="New LSP" description="Select the month, region and brand. The new LSP starts in Draft status." />
      <SectionCard title="LSP details">
        <div className="grid gap-4 md:grid-cols-3">
          <FieldSelect label="Month *" value={fields.month} options={months.map((m) => m.label)} onChange={(month) => setFields((f) => ({ ...f, month }))} />
          <FieldSelect label="Region *" value={fields.country} options={context.countries} onChange={(country) => setFields((f) => ({ ...f, country }))} />
          <FieldSelect label="Brand *" value={fields.brand} options={context.brands} onChange={(brand) => setFields((f) => ({ ...f, brand }))} />
        </div>
        <div className="mt-5 space-y-3">
          {openOne && (
            <Notice tone="warning">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span>
                  {openOne.id} for {openOne.month} / {openOne.country} / {openOne.brand} is <b>{openOne.status}</b>. Only one
                  open LSP is allowed per month, country and brand.
                </span>
                <Button size="sm" variant="outline" onClick={() => navigate(lspOpenPath(openOne, role))}>Open it</Button>
              </div>
            </Notice>
          )}
          {approvedOne && (
            <Notice tone="warning">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span>
                  {approvedOne.id} for {approvedOne.month} / {approvedOne.country} / {approvedOne.brand} is <b>approved</b>. Add new promotions to it
                  as a Mid-Month Addition (History → ⋮ → Add Mid-Month Promotions).
                </span>
                <Button size="sm" variant="outline" onClick={() => navigate(lspOpenPath(approvedOne, role))}>Open it</Button>
              </div>
            </Notice>
          )}
          {!context.brands.length && (
            <Notice tone="warning">No brands are available to you. Ask LSP Support to add them to the LSP Brand master.</Notice>
          )}
          {!context.countries.length && (
            <Notice tone="warning">No regions are available to you. Ask LSP Support to set up the LSP Region master or your region access.</Notice>
          )}
          <Notice>
            For a recurring promotion, use <b>History → ⋮ → Duplicate LSP</b>. The original approved LSP stays unchanged.
          </Notice>
        </div>
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="outline" onClick={() => navigate(`${LSP_BASE_PATH}/home`)}>Cancel</Button>
          <Button disabled={missing || creating || Boolean(openOne) || Boolean(approvedOne)} onClick={create}>
            {creating ? "Creating..." : "Create LSP"}
          </Button>
        </div>
      </SectionCard>
    </div>
  );
}
