import { format, isValid } from "date-fns";

// Every date in the Projects module is shown in one format.
export const DATE_FORMAT = "dd-MM-yyyy";
export const DATE_TIME_FORMAT = "dd-MM-yyyy HH:mm";

// Frappe sends yyyy-mm-dd[ hh:mm:ss], and Version history keeps the site
// format dd-mm-yyyy[ hh:mm:ss]. Both are read as local times.
const ISO = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?/;
const DMY = /^(\d{2})-(\d{2})-(\d{4})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?/;

const parse = (value: string): Date | null => {
  const text = value.trim();
  const iso = ISO.exec(text);
  const dmy = iso ? null : DMY.exec(text);
  if (!iso && !dmy) return null;
  const [year, month, day] = iso ? [iso[1], iso[2], iso[3]] : [dmy![3], dmy![2], dmy![1]];
  const [hour = "0", minute = "0", second = "0"] = (iso || dmy)!.slice(4);
  const date = new Date(Number(year), Number(month) - 1, Number(day), Number(hour), Number(minute), Number(second));
  return isValid(date) ? date : null;
};

const formatWith = (pattern: string) => (value?: string | null, empty = "—") => {
  if (!value) return empty;
  const date = parse(String(value));
  return date ? format(date, pattern) : String(value);
};

export const formatDate = formatWith(DATE_FORMAT);
export const formatDateTime = formatWith(DATE_TIME_FORMAT);
