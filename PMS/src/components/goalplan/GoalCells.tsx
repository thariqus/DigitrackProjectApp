import type { ReactNode } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { BOX_TEXTAREA_CLASS, FieldLabel, INPUT_CLASS, QUIET_TEXTAREA_CLASS } from "./fields";

// Goal cells shared by the yearly and quarterly tables.

// The chevron shows whether the goal's Description and Measure are open.
export function GoalNameCell({ label, value, editable, expanded, onToggle, onChange, children }: {
  label: string; value?: string; editable: boolean; expanded: boolean; onToggle: () => void;
  onChange: (value: string) => void; children?: ReactNode;
}) {
  const Chevron = expanded ? ChevronDown : ChevronRight;
  return (
    <td className="px-3 py-2">
      <div className="flex items-start gap-1">
        {/* Toggles open/closed. No focus on mouse-down, so the row's focus handler doesn't reopen it. */}
        <button type="button" aria-label={expanded ? "Hide description and measure" : "Show description and measure"}
          aria-expanded={expanded} onMouseDown={(e) => e.preventDefault()}
          onClick={(e) => { e.stopPropagation(); onToggle(); }}
          className="mt-1.5 shrink-0 rounded p-0.5 text-gray-400 hover:bg-gray-100 hover:text-gray-700">
          <Chevron className="size-4" />
        </button>
        <div className="min-w-0 flex-1">
          {/* A closed goal shows just its text; the edit box appears only when the goal is open. */}
          {editable && expanded ? (
            <textarea aria-label={label} rows={2} placeholder="Goal" className={`${QUIET_TEXTAREA_CLASS} h-14`} value={value ?? ""}
              onChange={(e) => onChange(e.target.value)} />
          ) : (
            <p className={`whitespace-pre-wrap break-words py-1.5 font-medium ${value ? "text-gray-800" : "text-gray-400"}`}>
              {value || (editable ? "Click to add the goal" : "")}
            </p>
          )}
          {children}
        </div>
      </div>
    </td>
  );
}

// The line under a goal: Description (wraps, scrolls up and down) and Measure,
// starting at the same left edge as the goal name.
export function GoalDetailRow({ id, columns, description, measure, editable, onDescription, onMeasure }: {
  id: string; columns: number; description?: string; measure?: string; editable: boolean;
  onDescription: (value: string) => void; onMeasure: (value: string) => void;
}) {
  return (
    <tr className="border-b bg-gray-50/40">
      <td colSpan={columns} className="px-3 pt-1 pb-3 pl-8">
        <div className="flex flex-wrap items-start gap-4">
          <div className="min-w-0 flex-[3_1_360px]">
            <FieldLabel htmlFor={`${id}-description`}>Description</FieldLabel>
            {editable ? (
              <textarea id={`${id}-description`} className={`${BOX_TEXTAREA_CLASS} mt-1 h-12`} value={description ?? ""}
                onChange={(e) => onDescription(e.target.value)} />
            ) : (
              <div className="mt-1 h-12 overflow-y-auto whitespace-pre-wrap break-words rounded-md border border-gray-100 bg-gray-50 px-3 py-2 text-xs text-gray-600">
                {description || "-"}
              </div>
            )}
          </div>
          <div className="min-w-0 flex-[1_1_200px]">
            <FieldLabel htmlFor={`${id}-measure`}>Measure</FieldLabel>
            {editable ? (
              <input id={`${id}-measure`} className={`${INPUT_CLASS} mt-1`} value={measure ?? ""} onChange={(e) => onMeasure(e.target.value)} />
            ) : (
              <p className="mt-1 whitespace-normal break-words text-sm text-gray-700">{measure || "-"}</p>
            )}
          </div>
        </div>
      </td>
    </tr>
  );
}

// Marks a goal that was added in a quarter, not in the approved yearly plan.
export function AddedTag({ quarter }: { quarter: string }) {
  return <span className="mt-0.5 inline-block rounded bg-success-50 px-1.5 py-0.5 text-[11px] font-medium text-success-700">Added in {quarter}</span>;
}
