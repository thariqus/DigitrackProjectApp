import type { ReactNode, SyntheticEvent } from "react";
import { PanelRightClose, PanelRightOpen, X } from "lucide-react";
import { BOX_TEXTAREA_CLASS, BTN_ICON, FieldLabel, INPUT_CLASS, QUIET_TEXTAREA_CLASS } from "./fields";

// Goal cells shared by the yearly and quarterly tables.

// The icon shows whether the goal's details are open in the side panel.
export function GoalNameCell({ label, value, editable, expanded, onToggle, onChange, children }: {
  label: string; value?: string; editable: boolean; expanded: boolean; onToggle: () => void;
  onChange: (value: string) => void; children?: ReactNode;
}) {
  const Icon = expanded ? PanelRightClose : PanelRightOpen;
  return (
    <td className="px-3 py-2">
      <div className="flex items-start gap-1">
        {/* Opens or closes the side panel. No focus on mouse-down, so the row's focus handler doesn't reopen it. */}
        <button type="button" aria-label={expanded ? "Hide goal details" : "Show goal details"}
          aria-expanded={expanded} onMouseDown={(e) => e.preventDefault()}
          onClick={(e) => { e.stopPropagation(); onToggle(); }}
          className={`mt-1.5 shrink-0 rounded p-0.5 hover:bg-gray-100 ${expanded ? "text-[#972e26]" : "text-gray-400 hover:text-gray-700"}`}>
          <Icon className="size-4" />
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

// Opens a row's goal in the side panel. A click in a field (UOM, U/D, a number) opens it only when
// the panel is already open: opening it narrows the table, which would pull an open dropdown away
// from its field. Buttons (delete, the panel icon) do their own thing. A click on the open goal's
// row (not in a field) closes it again; focus only opens, so tabbing through fields never closes it.
export function openRowOnClick(active: number | null, index: number, setActive: (index: number | null) => void) {
  return (e: SyntheticEvent) => {
    const target = e.target as HTMLElement;
    if (target.closest("button")) return;
    const inField = !!target.closest("select, input, textarea");
    if (inField && active === null) return;
    if (e.type === "click" && active === index && !inField) setActive(null);
    else setActive(index);
  };
}

// Slides in from the right, beside the goals table: the open goal's Description, Measure and
// Support required, one under the other, scrolling when they are long. `children` adds more
// blocks, such as the document.
export function GoalDetailPanel({ id, open, goal, onClose, description, measure, editable, onDescription, onMeasure,
  support, supportEditable = false, onSupport, children }: {
  id: string; open: boolean; goal?: string; onClose: () => void; description?: string; measure?: string; editable: boolean;
  onDescription: (value: string) => void; onMeasure: (value: string) => void;
  support?: string; supportEditable?: boolean; onSupport?: (value: string) => void; children?: ReactNode;
}) {
  return (
    <aside aria-label="Goal details" aria-hidden={!open}
      className={`shrink-0 overflow-hidden transition-[width,padding] duration-300 ease-out ${open ? "w-[21rem] pl-3" : "w-0"}`}>
      {open && (
        <div className="flex h-full w-80 flex-col overflow-hidden rounded-lg border bg-white">
          <div className="flex shrink-0 items-start justify-between gap-2 border-b bg-rose-50/70 px-4 py-3">
            <div className="min-w-0">
              <p className="text-xs font-medium text-gray-500">Goal details</p>
              <p className={`mt-0.5 line-clamp-2 break-words text-sm font-semibold ${goal ? "text-gray-800" : "text-gray-400"}`}>{goal || "New goal"}</p>
            </div>
            <button type="button" aria-label="Close goal details" className={`${BTN_ICON} shrink-0`} onClick={onClose}>
              <X className="size-4" />
            </button>
          </div>
          <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-4 py-4">
            <div>
              <FieldLabel htmlFor={`${id}-description`}>Description</FieldLabel>
              <LongText id={`${id}-description`} value={description} editable={editable} onChange={onDescription} height="h-40" />
            </div>
            <div>
              <FieldLabel htmlFor={`${id}-measure`}>Measure</FieldLabel>
              {editable ? (
                <input id={`${id}-measure`} className={`${INPUT_CLASS} mt-1`} value={measure ?? ""} onChange={(e) => onMeasure(e.target.value)} />
              ) : (
                <p className="mt-1 whitespace-normal break-words text-sm text-gray-700">{measure || "-"}</p>
              )}
            </div>
            {onSupport && (
              <div>
                <FieldLabel htmlFor={`${id}-support`}>Support required</FieldLabel>
                <LongText id={`${id}-support`} value={support} editable={supportEditable} onChange={onSupport} height="h-28" />
              </div>
            )}
            {children}
          </div>
        </div>
      )}
    </aside>
  );
}

function LongText({ id, value, editable, onChange, height }: {
  id: string; value?: string; editable: boolean; onChange: (value: string) => void; height: string;
}) {
  return editable ? (
    <textarea id={id} className={`${BOX_TEXTAREA_CLASS} mt-1 ${height}`} value={value ?? ""} onChange={(e) => onChange(e.target.value)} />
  ) : (
    <div id={id} className={`mt-1 ${height} overflow-y-auto whitespace-pre-wrap break-words rounded-md border border-gray-100 bg-gray-50 px-3 py-2 text-xs text-gray-600`}>
      {value || "-"}
    </div>
  );
}

// Marks a goal that was added in a quarter, not in the approved yearly plan.
export function AddedTag({ quarter }: { quarter: string }) {
  return <span className="mt-0.5 inline-block rounded bg-st-approved-soft px-1.5 py-0.5 text-[11px] font-medium text-st-approved">Added in {quarter}</span>;
}

// A perspective's name in a goals table. With onOpen, clicking it opens that perspective's goals in a pop-up.
export function PerspectiveName({ name, onOpen }: { name: string; onOpen?: (perspective: string) => void }) {
  if (!onOpen) return <span className="font-semibold text-gray-800">{name}</span>;
  return (
    <button type="button" title={`Open ${name} goals`} onClick={() => onOpen(name)}
      className="font-semibold text-gray-800 hover:text-[#972e26]">
      {name}
    </button>
  );
}
