import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import { MultiSelectCombobox } from "@/components/ui/multi-select";
import { useApproverSearch } from "@/hooks/adhoc";

import type { PickedApprover } from "./ApproverChainEditor";

interface ApproverSelectProps {
  value: PickedApprover[];
  onChange: (next: PickedApprover[]) => void;
  /** Approvers who already acted (on a resubmit); they stay on the request. */
  locked?: string[];
}

const label = (fullName: string, code: string) => `${fullName} · ${code}`;

/**
 * Pick approvers the same way as a Project's Participant List: one searchable multi-select.
 * New picks go to the end of the chain; the order is set in the list below it.
 */
export function ApproverSelect({ value, onChange, locked = [] }: ApproverSelectProps) {
  const [search, setSearch] = useState("");
  const [debounced, setDebounced] = useState("");
  const { data: found = [], isFetching } = useApproverSearch(debounced);

  useEffect(() => {
    const timer = setTimeout(() => setDebounced(search.trim()), 250);
    return () => clearTimeout(timer);
  }, [search]);

  // Names of everyone picked or found, so a badge keeps its label after the search changes.
  const names = useMemo(() => {
    const map = new Map(value.map((a) => [a.employee, a.full_name]));
    found.forEach((e) => map.set(e.name, e.full_name));
    return map;
  }, [value, found]);

  const options = found.map((e) => ({ value: e.name, label: label(e.full_name, e.name) }));
  const selectedOptions = value.map((a) => ({ value: a.employee, label: label(a.full_name, a.employee) }));

  const change = (codes: string[]) => {
    const kept = locked.filter((code) => value.some((a) => a.employee === code) && !codes.includes(code));
    if (kept.length) toast.info("Approvers who already acted stay on the request.");
    const wanted = new Set([...codes, ...kept]);
    const stay = value.filter((a) => wanted.has(a.employee));
    const added = codes
      .filter((code) => !value.some((a) => a.employee === code))
      .map((code) => ({ employee: code, full_name: names.get(code) ?? code }));
    onChange([...stay, ...added]);
  };

  return (
    <MultiSelectCombobox
      options={options}
      selectedOptions={selectedOptions}
      selected={value.map((a) => a.employee)}
      onChange={change}
      onSearch={setSearch}
      searchKeyword={search}
      placeholder="Select approvers"
      emptyMessage={isFetching ? "Searching..." : "No employee found."}
      maxVisible={3}
      className="font-normal"
    />
  );
}
