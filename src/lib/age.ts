/** Date groups for the Domain Age Sorter. Dates are YYYY-MM-DD, or null when not published. */
import type { LookupStatus } from "./rdap.ts";

export type View = "age" | "expiry";

export interface DatedDomain {
  domain: string;
  status: LookupStatus;
  created: string | null;
  expires: string | null;
  registrar: string;
  /** Null when the registry doesn't name one. */
  registrarRaw: string | null;
}

export interface DateGroup {
  id: string;
  label: string;
  hint?: string;
  color: string;
}

/** In days: how old it is, or how long until it expires. Each group holds what is below `under`. */
const BANDS: Record<View, (DateGroup & { under: number })[]> = {
  age: [
    { id: "a0", label: "Under 3 months old", color: "#10b981", under: 90 },
    { id: "a1", label: "3 to 12 months old", color: "#38bdf8", under: 365 },
    { id: "a2", label: "1 to 3 years old", color: "#6d5efc", under: 3 * 365 },
    { id: "a3", label: "3 to 10 years old", color: "#c084fc", under: 3652 },
    { id: "a4", label: "Over 10 years old", color: "#eab308", under: Infinity },
  ],
  expiry: [
    { id: "e0", label: "Past its expiry date", color: "#ef4444", under: 0 },
    { id: "e1", label: "Under 30 days left", color: "#f97316", under: 31 },
    { id: "e2", label: "1 to 3 months left", color: "#eab308", under: 91 },
    { id: "e3", label: "3 to 12 months left", color: "#38bdf8", under: 366 },
    { id: "e4", label: "Over a year left", color: "#10b981", under: Infinity },
  ],
};
export const NO_DATE = "none";
export const NOT_FOUND = "missing";
export const NOT_CHECKED = "busy";
const REST: DateGroup[] = [
  { id: NO_DATE, label: "No public date", hint: "Not available to look up", color: "#8a8aa0" },
  { id: NOT_FOUND, label: "Not found", hint: "Maybe not registered", color: "#f43f5e" },
  { id: NOT_CHECKED, label: "Not checked yet", hint: "No answer so far", color: "#a8a29e" },
];
export const groupsFor = (view: View): DateGroup[] => [...BANDS[view], ...REST];

/** Whole days from one date to another, ignoring the time of day. */
const daysBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);

export function groupOf(row: DatedDomain, view: View, today: string): string {
  if (row.status === "busy") return NOT_CHECKED;
  if (row.status === "missing") return NOT_FOUND;
  const date = view === "age" ? row.created : row.expires;
  if (!date) return NO_DATE;
  const days = view === "age" ? daysBetween(date, today) : daysBetween(today, date);
  return BANDS[view].find((b) => days < b.under)!.id;
}

function span(days: number): string {
  const [n, unit] =
    days < 61 ? [days, "day"] : days < 730 ? [Math.floor(days / 30.4), "month"] : [Math.floor((days + 1) / 365.25), "year"];
  return `${n} ${unit}${n === 1 ? "" : "s"}`;
}

/** "29 years old", "expires in 3 months", or why there is no date. */
export function describe(row: DatedDomain, view: View, today: string): string {
  if (row.status === "busy") return "Not checked yet";
  if (row.status === "missing") return "Not in the registry";
  if (row.status === "hosted") return "A name on a shared host";
  const date = view === "age" ? row.created : row.expires;
  if (!date) return row.status === "unlisted" ? "Not available for this ending" : "Date not published";
  if (view === "age") return `${span(Math.max(0, daysBetween(date, today)))} old`;
  const left = daysBetween(today, date);
  return left < 0 ? `expired ${span(-left)} ago` : left === 0 ? "expires today" : `expires in ${span(left)}`;
}
