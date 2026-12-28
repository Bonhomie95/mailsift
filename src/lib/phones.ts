/**
 * Rules for the Phone Sorter: find phone numbers in a messy list, work out the
 * country and the kind of line, and write each one the same way. Offline: it
 * knows how numbers are built, not whether a line is in service.
 *
 * Pulls in every country's numbering rules, so load it on demand.
 */
import { parsePhoneNumberFromString, type CountryCode, type PhoneNumber } from "libphonenumber-js/max";

export type Line = "mobile" | "landline" | "either" | "tollfree" | "other";

export interface PhoneRow {
  /** +447400123456 */
  plain: string;
  /** +44 7400 123456 */
  spaced: string;
  /** 07400 123456, as dialled inside the country */
  local: string;
  line: Line;
  /** As it was written in the list. */
  raw: string;
}
export interface ProblemRow {
  raw: string;
  why?: string;
}
export interface PhoneResult {
  /** Biggest first. A null iso is an international number such as +800. */
  countries: { iso: string | null; rows: PhoneRow[] }[];
  /** No country code, and nothing to say which country it is from. */
  noCode: ProblemRow[];
  invalid: ProblemRow[];
  /** Repeats that were dropped, however they were written. */
  duplicates: number;
  /** Columns the numbers were read from, when the list has a header row. */
  columns: string[];
}

const LINES: Record<string, Line> = {
  MOBILE: "mobile",
  FIXED_LINE: "landline",
  // The US, Canada and a few others don't tell the two apart.
  FIXED_LINE_OR_MOBILE: "either",
  TOLL_FREE: "tollfree",
};

// --- Finding numbers --------------------------------------------------------

/** One cell and what ends it. Quoted cells may hold separators and line breaks. */
const CELL = /("(?:[^"]|""){0,2000}"(?=[\t,;|\r\n]|$)|[^\t,;|\r\n]*)([\t,;|]|\r?\n|\r|$)/g;
const PHONE_COLUMN = /phone|mobil|\bcell|\btel(\b|e[fp])|whats ?app|\bfax|\bhandy\b|celular|m[oó]vil|\bgsm\b|msisdn|手机|电话|電話/i;

// Things made of digits that aren't phone numbers.
const NOT_PHONES = new RegExp(
  [
    /\S{0,80}(?:@|:\/\/|www\.)\S*/, // emails and links (bounded, or a long word takes seconds)
    /\b(?:19|20)\d\d(?<a>[-/.])(?:0?[1-9]|1[0-2])\k<a>(?:0?[1-9]|[12]\d|3[01])\b/, // 2026-12-28
    /\b\d{1,2}(?<b>[-/.])\d{1,2}\k<b>(?:19|20)\d\d\b/, // 28/12/2026
    /\b(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\b(?!\.\d)/, // IP address
    /\b1[5-9]\d{11}\b/, // time in milliseconds
  ]
    .map((r) => r.source)
    .join("|"),
  "gi",
);
const PRICE_OR_MAP = /^\d+\.\d{1,2}$|^\d{1,3}\.\d{5,}$/;
const ROUNDED = /^\W*\d(?:\.\d+)?E\+\d+\W*$/i; // 4.47911E+11
const PHONE = /(^|[^\w.@+#$€£-])((?:\(?\+\s?)?\(?\d[\d\s().\-/]{4,30}\d)(\s*(?:ext\.?|x|#)\s*\d{1,6})?(?![\w@])/gi;

/** Copied text hides direction marks in numbers and uses other dashes and digits. */
function tidy(s: string): string {
  if (!/[^\x20-\x7e]/.test(s)) return s;
  return s
    .normalize("NFKC")
    .replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, "")
    .replace(/[\u2010-\u2015\u2212]/g, "-")
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x6f0));
}

const digitsOf = (s: string) => s.replace(/\D/g, "");

/** The phone-like pieces of one cell. */
export function numbersIn(cell: string): ProblemRow[] {
  const text = tidy(cell);
  if (ROUNDED.test(text)) return [{ raw: text.replace(/"/g, "").trim(), why: "Rounded by a spreadsheet" }];
  const found: ProblemRow[] = [];
  const clean = text.replace(NOT_PHONES, ";").replace(/([a-z])\.(?=[\d+(])/gi, "$1 ").replace(/\s\/\s/g, ";");
  for (const [, , main, ext = ""] of clean.matchAll(PHONE)) {
    const count = digitsOf(main).length;
    if (count < 7 || PRICE_OR_MAP.test(main)) continue;
    if (count <= 15) {
      found.push({ raw: main + ext });
      continue;
    }
    // Several numbers with only spaces between them.
    const parts = main.trim().split(/\s+/);
    if (parts.length > 1 && parts.every((p) => digitsOf(p).length >= 7 && digitsOf(p).length <= 15))
      found.push(...parts.map((raw) => ({ raw })));
    else found.push({ raw: main, why: "Too many digits" });
  }
  return found;
}

// --- One number -------------------------------------------------------------

const parse = (s: string, country?: string) => {
  const p = parsePhoneNumberFromString(s, { defaultCountry: country as CountryCode | undefined, extract: false });
  return p?.isValid() ? p : null;
};

/** `country` is where numbers without a country code are from, "" if unknown. */
export function readNumber(raw: string, country: string): PhoneNumber | "noCode" | { why: string } {
  const main = raw.replace(/\s*(?:ext|x|#).*$/i, "");
  const digits = digitsOf(main);
  if (main.includes("+")) {
    const p = parsePhoneNumberFromString("+" + digits, { extract: false });
    if (p?.isValid()) return p;
    return { why: !p ? "No such country code" : p.isPossible() ? "No such number" : "Wrong length" };
  }
  const p =
    (digits.startsWith("00") && parse("+" + digits.slice(2))) ||
    (country && parse(digits, country)) ||
    // 447400123456, with the + left off. Shorter ones could be a local number
    // from somewhere else, so those are not guessed.
    (digits.length >= 11 && digits[0] !== "0" && parse("+" + digits));
  if (p) return p;
  return country ? { why: "Not a number in the country you chose" } : "noCode";
}

// --- The whole list ---------------------------------------------------------

/** `pause` runs every few milliseconds with the share done (0 to 1), so the page can redraw. */
export async function sortPhones(
  text: string,
  country: string,
  pause?: (share: number) => Promise<void> | void,
): Promise<PhoneResult> {
  const byCountry = new Map<string | null, PhoneRow[]>();
  const noCode: ProblemRow[] = [];
  const invalid: ProblemRow[] = [];
  const seen = new Set<string>();
  const columns = new Set<string>();
  let duplicates = 0;

  function add(found: ProblemRow) {
    const read = found.why ? { why: found.why } : readNumber(found.raw, country);
    const good = read !== "noCode" && "number" in read ? read : null;
    // Unreadable ones are compared by their digits; "E+11" ones by their text.
    const key = good ? good.number : "?" + (found.why ? found.raw : digitsOf(found.raw));
    if (seen.has(key)) return void duplicates++;
    seen.add(key);
    if (read === "noCode") noCode.push({ raw: found.raw });
    else if (!good) invalid.push({ raw: found.raw, why: (read as { why: string }).why });
    else {
      const iso = good.country ?? null;
      const rows = byCountry.get(iso) ?? [];
      if (!rows.length) byCountry.set(iso, rows);
      rows.push({
        plain: good.number,
        spaced: good.formatInternational(),
        local: good.formatNational(),
        line: LINES[good.getType() ?? ""] ?? "other",
        raw: found.raw,
      });
    }
  }

  // With a header row, only its phone columns are read: a customer ID can look
  // exactly like a phone number. Rows of another width are read in full, so an
  // untidy file never loses numbers. A header can only come first or after a
  // blank line (each sheet of a workbook), or "T-Mobile" in a row would be one.
  let header: { width: number; phone: Set<number> } | null = null;
  let first = true;
  function addRow(cells: string[]) {
    const names = cells.map((c) => c.replace(/"/g, "").trim());
    if (cells.length === 1 && !names[0]) {
      header = null;
      first = true;
      return;
    }
    const top = first;
    first = false;
    if (top && cells.length > 1 && names.every((n) => n.length <= 40 && digitsOf(n).length < 5)) {
      const phone = names.flatMap((n, i) => (PHONE_COLUMN.test(n) ? [i] : []));
      if (phone.length) {
        header = { width: cells.length, phone: new Set(phone) };
        phone.forEach((i) => columns.add(names[i]));
        return;
      }
    }
    const only = header?.width === cells.length ? header.phone : null;
    cells.forEach((cell, i) => {
      if (!only || only.has(i)) numbersIn(cell).forEach(add);
    });
  }

  let cells: string[] = [];
  let last = performance.now();
  CELL.lastIndex = 0;
  while (CELL.lastIndex < text.length) {
    const at = CELL.lastIndex;
    const [, cell, end] = CELL.exec(text)!;
    const next = at + cell.length + end.length;
    cells.push(cell);
    if (!/^[\t,;|]$/.test(end)) {
      addRow(cells);
      cells = [];
      if (performance.now() - last > 30) {
        await pause?.(next / text.length);
        last = performance.now();
      }
    }
    CELL.lastIndex = next; // also undoes any change made during the pause
  }
  if (cells.length) addRow(cells);

  return {
    countries: [...byCountry].map(([iso, rows]) => ({ iso, rows })).sort((a, b) => b.rows.length - a.rows.length),
    noCode,
    invalid,
    duplicates,
    columns: [...columns],
  };
}
