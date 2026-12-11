import { useState, type ReactNode, type SelectHTMLAttributes } from "react";
import { ChevronDown } from "lucide-react";
import type { Uom } from "@/hooks/goalplan";

// Button styles copied from the DigiTrack Items screen (#972e26 primary).
export const BTN_PRIMARY =
  "inline-flex h-9 items-center justify-center gap-2 rounded-md bg-[#972e26] px-4 text-sm font-medium text-white shadow-xs transition hover:bg-[#972e26]/90 disabled:pointer-events-none disabled:opacity-50";
export const BTN_OUTLINE =
  "inline-flex h-9 items-center justify-center gap-2 rounded-md border border-gray-300 bg-white px-4 text-sm font-medium text-gray-700 shadow-xs transition hover:bg-gray-50 disabled:pointer-events-none disabled:opacity-50";
export const BTN_ICON =
  "inline-flex size-8 items-center justify-center rounded-md text-gray-500 transition hover:bg-gray-100 hover:text-gray-800";

// Fields are a value on an underline, not a box.
const LINE =
  "rounded-none border-0 border-b border-gray-300 bg-transparent px-1 text-sm text-gray-800 placeholder:text-gray-400 hover:border-gray-500 focus:border-[#972e26] focus:outline-none disabled:text-gray-500";
export const INPUT_CLASS = `w-full ${LINE} h-8`;
// Long text (description, comment) goes in a fixed-height box that scrolls.
export const BOX_TEXTAREA_CLASS =
  "w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-sm text-gray-800 placeholder:text-gray-400 focus:border-[#972e26] focus:outline-none focus:ring-[3px] focus:ring-[#972e26]/20 disabled:bg-gray-50 disabled:text-gray-500 resize-none overflow-y-auto";
// No spinner arrows on numbers. Number fields take only their own small width
// (set by the caller), so the underline stays compact while editing.
const NO_SPINNER = "[appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none";
export const NUMBER_CLASS = `${LINE} h-8 text-right ${NO_SPINNER}`;
// In the goals tables the underline shows only while the field is being edited.
const QUIET_NUMBER_CLASS = `rounded-none border-0 border-b border-transparent bg-transparent px-1 h-8 text-right text-sm text-gray-800 placeholder:text-gray-300 focus:border-[#972e26] focus:outline-none disabled:text-gray-500 ${NO_SPINNER}`;

// A goal name in the tables: plain text, with the underline shown only while it is being edited.
export const QUIET_TEXTAREA_CLASS =
  "w-full resize-none overflow-y-auto rounded-none border-0 border-b border-transparent bg-transparent px-1 py-1.5 text-sm font-medium text-gray-800 placeholder:text-gray-400 focus:border-[#972e26] focus:outline-none";

// Numbers in the goal tables. Up to 999,999 with separators (1,250.5); bigger values short
// (750.5 M, 99.99 B), cut, not rounded, so an actual never looks higher than it is.
const FULL = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });
export const formatNumber = (value: number | null | undefined) => (value == null ? "" : FULL.format(Number(value)));
export function shortNumber(value: number | null | undefined) {
  if (value == null) return "";
  const n = Number(value);
  const units: [number, string][] = [[1e12, "T"], [1e9, "B"], [1e6, "M"]];
  const unit = units.find(([size]) => Math.abs(n) >= size);
  if (!unit) return FULL.format(n);
  return `${FULL.format(Math.trunc((n / unit[0]) * 100) / 100)} ${unit[1]}`;
}

// A number in a table cell: short form, with the full value on hover when it was shortened.
export function Num({ value, suffix = "" }: { value: number | null | undefined; suffix?: string }) {
  if (value == null) return <span className="text-gray-300">-</span>;
  const short = shortNumber(value);
  const full = formatNumber(value);
  return <span className="whitespace-nowrap" title={short !== full ? `${full}${suffix}` : undefined}>{short}{suffix}</span>;
}

// The number fields in the goal tables. Away from the field the value shows short (99.99 B);
// while typing it shows in full and the field widens over its neighbours so every digit is visible.
function NumberBox({ label, value, placeholder, onValue, className, disabled, quiet }: {
  label: string; value: number | null | undefined; placeholder: string; onValue: (raw: string) => void;
  className: string; disabled?: boolean; quiet?: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const shown = value == null || (placeholder === "0" && !value) ? "" : value;
  const raw = String(shown);
  const style = editing ? { width: `${Math.max(raw.length + 2, 4)}ch` } : undefined;
  return (
    <input aria-label={label} inputMode="decimal" placeholder={placeholder} disabled={disabled}
      type={editing ? "number" : "text"}
      className={`${quiet ? QUIET_NUMBER_CLASS : NUMBER_CLASS} ${className} ${editing ? "relative z-20 bg-white shadow-theme-xs" : ""}`}
      style={style}
      value={editing ? raw : shown === "" ? "" : shortNumber(Number(shown))}
      title={!editing && shown !== "" && shortNumber(Number(shown)) !== formatNumber(Number(shown)) ? formatNumber(Number(shown)) : undefined}
      onFocus={(e) => { setEditing(true); const el = e.target; requestAnimationFrame(() => el.select()); }}
      onBlur={() => setEditing(false)}
      // Weightage, targets and actuals are 0 or more: no minus sign, no exponent.
      min={0}
      onKeyDown={(e) => { if (["-", "+", "e", "E"].includes(e.key)) e.preventDefault(); }}
      onChange={(e) => editing && !(Number(e.target.value) < 0) && onValue(e.target.value)} />
  );
}

// Shows an empty field instead of 0, and selects the value on click so typing
// replaces a filled-in value (e.g. a split quarter target) instead of adding to it.
export function NumberInput({ label, value, onChange, className = "w-12", disabled, quiet }: {
  label: string; value: number; onChange: (v: number) => void; className?: string; disabled?: boolean; quiet?: boolean;
}) {
  return (
    <NumberBox label={label} value={value} placeholder="0" className={className} disabled={disabled} quiet={quiet}
      onValue={(raw) => onChange(raw === "" ? 0 : Number(raw))} />
  );
}

// An entered value that may be 0: an empty box is null ("not entered"), a typed 0 stays 0.
export function OptionalNumberInput({ label, value, onChange, className = "w-12", quiet }: {
  label: string; value: number | null | undefined; onChange: (v: number | null) => void; className?: string; quiet?: boolean;
}) {
  return (
    <NumberBox label={label} value={value} placeholder="-" className={className} quiet={quiet}
      onValue={(raw) => onChange(raw === "" ? null : Number(raw))} />
  );
}

export function FieldLabel({ htmlFor, children, required }: { htmlFor?: string; children: ReactNode; required?: boolean }) {
  return (
    <label htmlFor={htmlFor} className="block text-xs font-medium text-gray-500">
      {children}{required && <span className="text-red-600"> *</span>}
    </label>
  );
}

export function IconButton({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" aria-label={label} title={label} onClick={onClick} className={BTN_ICON}>
      {children}
    </button>
  );
}

// The browser's own arrow sits at a different place in each browser, so draw ours 3px inside the right edge.
export function SelectBox({ className = "", children, ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <div className="relative">
      <select {...props} className={`${INPUT_CLASS} appearance-none pr-6 ${className}`}>
        {children}
      </select>
      <ChevronDown aria-hidden="true" className="pointer-events-none absolute right-[3px] top-1/2 size-4 -translate-y-1/2 text-gray-500" />
    </div>
  );
}

// U/D in the goals tables: only as wide as one letter and its chevron.
export function DirectionSelect({ value, onChange }: { value: "U" | "D"; onChange: (value: "U" | "D") => void }) {
  return (
    <div className="relative inline-block">
      <select aria-label="U/D" value={value} onChange={(e) => onChange(e.target.value as "U" | "D")}
        className="h-8 w-9 appearance-none rounded-none border-0 border-b border-gray-300 bg-transparent pl-1 pr-4 text-sm text-gray-800 hover:border-gray-500 focus:border-[#972e26] focus:outline-none">
        <option value="U">U</option>
        <option value="D">D</option>
      </select>
      <ChevronDown aria-hidden="true" className="pointer-events-none absolute right-[3px] top-1/2 size-3.5 -translate-y-1/2 text-gray-500" />
    </div>
  );
}

// Short names shown for a UOM; the saved value stays Percentage / Number / Text.
const UOM_LABELS: Record<string, string> = { Percentage: "%", Number: "Nos", Text: "Text" };
export const uomLabel = (uom?: Uom) => (uom ? UOM_LABELS[uom] ?? uom : "-");

export function UomSelect({ value, onChange }: { value?: Uom; onChange: (value: Uom) => void }) {
  return (
    <div className="relative inline-block">
      <select aria-label="UOM" value={value ?? ""} onChange={(e) => onChange(e.target.value as Uom)}
        className="h-8 w-16 appearance-none rounded-none border-0 border-b border-gray-300 bg-transparent pl-1 pr-5 text-sm text-gray-800 hover:border-gray-500 focus:border-[#972e26] focus:outline-none">
        <option value="">Select</option>
        <option value="Percentage">%</option>
        <option value="Number">Nos</option>
        <option value="Text">Text</option>
      </select>
      <ChevronDown aria-hidden="true" className="pointer-events-none absolute right-[3px] top-1/2 size-3.5 -translate-y-1/2 text-gray-500" />
    </div>
  );
}
