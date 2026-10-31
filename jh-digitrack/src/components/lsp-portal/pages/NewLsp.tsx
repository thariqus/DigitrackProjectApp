import { useMemo, useState } from "react";
import { Navigate, useNavigate } from "react-router";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";

import { notifyError } from "../api";
import { LSP_BASE_PATH, OPEN_STATUSES } from "../constants";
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
  // The flow allows one open LSP per Month / Country / Brand
  const openOne = lsps.find(
    (x) =>
      x.monthDate === monthDate &&
      x.country === fields.country &&
      x.brand === fields.brand &&
      OPEN_STATUSES.includes(x.status)
  );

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
      <PageHeader title="New LSP" description="Select the month, country and brand. The new LSP starts in Draft status." />
      <SectionCard title="LSP details">
        <div className="grid gap-4 md:grid-cols-3">
          <FieldSelect label="Month *" value={fields.month} options={months.map((m) => m.label)} onChange={(month) => setFields((f) => ({ ...f, month }))} />
          <FieldSelect label="Country *" value={fields.country} options={context.countries} onChange={(country) => setFields((f) => ({ ...f, country }))} />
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
          {!context.brands.length && (
            <Notice tone="warning">No brands are set up yet. Ask an administrator to add them to the LSP Brand master.</Notice>
          )}
          {!context.countries.length && (
            <Notice tone="warning">No countries are set up yet. Ask an administrator to import customers into the LSP Customer master.</Notice>
          )}
          <Notice>
            For a recurring promotion, use <b>History → ⋮ → Duplicate LSP</b>. The original approved LSP stays unchanged.
          </Notice>
        </div>
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="outline" onClick={() => navigate(`${LSP_BASE_PATH}/home`)}>Cancel</Button>
          <Button disabled={missing || creating || Boolean(openOne)} onClick={create}>
            {creating ? "Creating..." : "Create LSP"}
          </Button>
        </div>
      </SectionCard>
    </div>
  );
}
