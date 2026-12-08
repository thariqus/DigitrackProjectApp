import { setGoalYear } from "@/hooks/goalYear";
import { SelectBox } from "./fields";

export default function YearSelect({ year, years }: { year: string; years: string[] }) {
  if (years.length < 2) return <span className="text-lg font-semibold text-gray-800">{year}</span>;
  return (
    <SelectBox aria-label="Year" className="min-w-32 font-medium" value={year} onChange={(e) => setGoalYear(e.target.value)}>
      {years.map((y) => <option key={y} value={y}>{y}</option>)}
    </SelectBox>
  );
}
