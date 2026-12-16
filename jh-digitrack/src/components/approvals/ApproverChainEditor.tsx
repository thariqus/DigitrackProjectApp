import { useState } from "react";
import { ArrowDown, ArrowUp, GitBranch, Loader2, Network, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { fetchReportingLine, useHierarchyOrder } from "@/hooks/adhoc";
import { errorMessage } from "@/utils/server-message";

import { ApproverPicker } from "./ApproverPicker";
import { rankLabel } from "./shared";

export interface PickedApprover {
  employee: string;
  full_name: string;
}

interface ApproverChainEditorProps {
  value: PickedApprover[];
  onChange: (next: PickedApprover[]) => void;
  sortByHierarchy: boolean;
  onSortByHierarchyChange: (next: boolean) => void;
}

/**
 * The approval levels of a new or resubmitted request. The user orders them by hand, or turns
 * on "Sort by hierarchy" to let the reporting chain decide (most junior first, most senior last).
 */
export function ApproverChainEditor({ value, onChange, sortByHierarchy, onSortByHierarchyChange }: ApproverChainEditorProps) {
  const [loadingLine, setLoadingLine] = useState(false);
  const codes = value.map((a) => a.employee);
  const { data: ordered, isFetching } = useHierarchyOrder(codes, sortByHierarchy);

  // With hierarchy on, show the server's order; it is the order the request will be saved in.
  const rows = sortByHierarchy && ordered?.length === value.length
    ? ordered.map((o) => ({ employee: o.employee, full_name: o.full_name, rank: o.rank, reportsTo: o.reports_to }))
    : value.map((a) => ({ ...a, rank: undefined, reportsTo: [] as string[] }));

  const move = (index: number, step: number) => {
    const next = [...value];
    [next[index], next[index + step]] = [next[index + step], next[index]];
    onChange(next);
  };

  const addReportingLine = async () => {
    setLoadingLine(true);
    try {
      const line = await fetchReportingLine();
      const fresh = line.filter((m) => !codes.includes(m.employee));
      if (!line.length) toast.info("No reporting manager is set for you in HRMS.");
      else if (!fresh.length) toast.info("Your reporting line is already in the list.");
      onChange([...value, ...fresh]);
    } catch (error) {
      toast.error(errorMessage(error, "Could not load your reporting line."));
    } finally {
      setLoadingLine(false);
    }
  };

  return (
    <div className="flex min-h-0 flex-col gap-2">
      <div className="flex shrink-0 flex-wrap items-center gap-2">
        <ApproverPicker exclude={codes} onPick={(e) => onChange([...value, { employee: e.name, full_name: e.full_name }])} />
        <Button type="button" variant="outline" size="sm" onClick={addReportingLine} disabled={loadingLine}>
          {loadingLine ? <Loader2 className="h-4 w-4 animate-spin" /> : <GitBranch className="h-4 w-4" />}
          My reporting line
        </Button>
        <label className="ml-auto flex items-center gap-2 text-sm">
          <Network className="h-4 w-4 text-muted-foreground" />
          Sort by hierarchy
          <Switch checked={sortByHierarchy} onCheckedChange={onSortByHierarchyChange} />
          {sortByHierarchy && isFetching && <Loader2 className="h-3 w-3 animate-spin text-muted-foreground" />}
        </label>
      </div>

      <div className="min-h-24 flex-1 overflow-y-auto rounded-md border">
        {rows.length === 0 ? (
          <p className="p-4 text-center text-sm text-muted-foreground">
            Add the people who must approve, in the order they should approve.
          </p>
        ) : (
          <ol className="divide-y">
            {rows.map((row, index) => (
              <li key={row.employee} className="flex items-center gap-3 px-3 py-2">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#972e26]/10 text-xs font-semibold text-[#972e26]">
                  {index + 1}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium">{row.full_name}</div>
                  <div className="truncate text-xs text-muted-foreground">
                    {row.employee}
                    {row.rank !== undefined && ` · ${rankLabel(row.rank)}`}
                    {row.reportsTo.length > 0 && ` · reports to ${row.reportsTo[0]}`}
                  </div>
                </div>
                {!sortByHierarchy && (
                  <>
                    <Button type="button" variant="ghost" size="icon" className="h-7 w-7" aria-label="Move up"
                      disabled={index === 0} onClick={() => move(index, -1)}>
                      <ArrowUp className="h-4 w-4" />
                    </Button>
                    <Button type="button" variant="ghost" size="icon" className="h-7 w-7" aria-label="Move down"
                      disabled={index === rows.length - 1} onClick={() => move(index, 1)}>
                      <ArrowDown className="h-4 w-4" />
                    </Button>
                  </>
                )}
                <Button type="button" variant="ghost" size="icon" className="h-7 w-7" aria-label="Remove"
                  onClick={() => onChange(value.filter((a) => a.employee !== row.employee))}>
                  <Trash2 className="h-4 w-4" />
                </Button>
              </li>
            ))}
          </ol>
        )}
      </div>
      {sortByHierarchy && rows.some((r) => r.rank === null) && (
        <p className="shrink-0 text-xs text-amber-700">
          Approvers marked "Not in hierarchy" have no reporting line in HRMS; they are placed last.
        </p>
      )}
    </div>
  );
}
