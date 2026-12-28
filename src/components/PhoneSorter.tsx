"use client";

import { useMemo, useState } from "react";
import { COUNTRIES, countryColor, countryName, isoToFlag } from "@/lib/countries";
import { downloadCsv, downloadText, fileStamp } from "@/lib/exportUtils";
import type { Line, PhoneResult, PhoneRow, ProblemRow } from "@/lib/phones";
import { EMPTY_LIST, EmptyResults, ExportButtons, GroupList, GroupRow, ListInput, hasInput, redraw, sameInput, sourceText, useCopy } from "./ListTool";

const LINES: { id: Line; label: string }[] = [
  { id: "mobile", label: "Mobile" },
  { id: "landline", label: "Landline" },
  { id: "either", label: "Mobile or landline" },
  { id: "tollfree", label: "Toll-free" },
  { id: "other", label: "Other" },
];
const lineLabel = (id: Line) => LINES.find((l) => l.id === id)!.label;

const FORMATS: { id: string; label: string; write: (r: PhoneRow) => string }[] = [
  { id: "plain", label: "", write: (r) => r.plain },
  { id: "spaced", label: "", write: (r) => r.spaced },
  { id: "digits", label: " (no +)", write: (r) => r.plain.slice(1) },
  { id: "local", label: " (local)", write: (r) => r.local },
];
const SAMPLE = { plain: "+14155552671", spaced: "+1 415 555 2671", local: "(415) 555-2671" } as PhoneRow;

const COUNTRY_OPTIONS = Object.entries(COUNTRIES)
  .filter(([iso]) => iso !== "AQ") // Antarctica has no numbering plan
  .map(([iso, c]) => ({ iso, name: c.name }))
  .sort((a, b) => a.name.localeCompare(b.name));

/** The country the browser is set to, e.g. US for "en-US". */
function homeCountry(): string {
  try {
    const region = new Intl.Locale(navigator.language).region ?? "";
    return COUNTRIES[region] ? region : "";
  } catch {
    return "";
  }
}

// Country codes are two letters, so these can't clash with one.
const INTERNATIONAL = "international";
const NO_CODE = "noCode";
const INVALID = "invalid";

const selectClass =
  "min-h-11 w-full rounded-lg border border-fg/15 bg-ink-700 pl-3 pr-9 text-base text-fg/90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-400 sm:min-h-10 sm:text-sm";

export default function PhoneSorter() {
  const [input, setInput] = useState(EMPTY_LIST);
  const [home, setHome] = useState(homeCountry);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<(PhoneResult & { from: typeof input; home: string }) | null>(null);
  const [format, setFormat] = useState(FORMATS[0]);
  // What is switched off, so countries and kinds that turn up later start on.
  const [offLines, setOffLines] = useState<Set<Line>>(new Set());
  const [offCountries, setOffCountries] = useState<Set<string>>(new Set());
  const [open, setOpen] = useState<string | null>(null);
  const { copied, copy } = useCopy(setError);

  async function sort() {
    setError(null);
    setOpen(null);
    setProgress(0);
    try {
      const { sortPhones } = await import("@/lib/phones");
      const sorted = await sortPhones(sourceText(input), home, (share) => {
        setProgress(share);
        return redraw();
      });
      const found = sorted.countries.length || sorted.noCode.length || sorted.invalid.length;
      setResult(found ? { ...sorted, from: input, home } : null);
      setOffLines(new Set());
      setOffCountries(new Set());
      if (!found) setError("No phone numbers found. Paste a list or upload a file.");
    } catch {
      setError("Something went wrong. Check your connection and try again.");
    } finally {
      setProgress(null);
    }
  }

  const lineCounts = useMemo(() => {
    const counts = new Map<Line, number>();
    for (const c of result?.countries ?? []) for (const r of c.rows) counts.set(r.line, (counts.get(r.line) ?? 0) + 1);
    return counts;
  }, [result]);

  /** Countries with only the kinds of line that are on. */
  const groups = useMemo(
    () =>
      (result?.countries ?? []).map(({ iso, rows }) => ({
        id: iso ?? INTERNATIONAL,
        label: iso ? `${isoToFlag(iso)}\u2002${countryName(iso)}` : "🌐\u2002International",
        name: iso ? countryName(iso) : "International",
        color: iso ? countryColor(iso) : "#8a8aa0",
        rows: offLines.size ? rows.filter((r) => !offLines.has(r.line)) : rows,
      })),
    [result, offLines],
  );
  const keptGroups = groups.filter((g) => !offCountries.has(g.id));
  const keptCount = keptGroups.reduce((n, g) => n + g.rows.length, 0);
  const numbers = (rows: PhoneRow[]) => rows.map(format.write).join("\n");
  const keptNumbers = () => keptGroups.map((g) => numbers(g.rows)).filter(Boolean).join("\n");
  const table = () => [
    ["phone", "country", "type", "original"],
    ...keptGroups.flatMap((g) => g.rows.map((r) => [format.write(r), g.name, lineLabel(r.line), r.raw])),
  ];
  async function downloadXlsx() {
    try {
      const XLSX = await import("xlsx");
      const book = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(table()), "Phones");
      XLSX.writeFile(book, `mailsift-phones_${fileStamp()}.xlsx`);
    } catch {
      setError("Could not make the Excel file. Try CSV instead.");
    }
  }

  const problems: { id: string; label: string; hint: string; color: string; rows: ProblemRow[] }[] = result
    ? [
        { id: NO_CODE, label: "No country code", hint: "Choose their country first", color: "#eab308", rows: result.noCode },
        { id: INVALID, label: "Not valid", hint: "Wrong length or digits", color: "#ef4444", rows: result.invalid },
      ].filter((p) => p.rows.length)
    : [];
  const valid = result?.countries.reduce((n, c) => n + c.rows.length, 0) ?? 0;
  const total = valid + (result ? result.noCode.length + result.invalid.length + result.duplicates : 0);
  const shown = groups.find((g) => g.id === open && g.rows.length);
  const shownProblem = problems.find((p) => p.id === open);
  const sample = result?.countries[0]?.rows[0] ?? SAMPLE;
  const toggle = (id: string) => setOpen(open === id ? null : id);

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1.1fr_0.9fr]">
        <ListInput
          input={input}
          onInput={setInput}
          label="Phone numbers to sort"
          placeholder={"Paste phone numbers, or whole rows from a spreadsheet...\n\n+44 7400 123456, (415) 555-2671\n0803 123 4567; +49 171 1234567"}
          verbs={{ run: "Sort numbers", again: "Sort again", busy: "Sorting…" }}
          progress={progress}
          stale={!!result && progress === null && hasInput(input) && (!sameInput(result.from, input) || result.home !== home)}
          error={error}
          onError={setError}
          onRun={sort}
          onClear={() => {
            setInput(EMPTY_LIST);
            setResult(null);
            setOpen(null);
            setError(null);
          }}
          canClear={hasInput(input) || !!result}
        >
          <label className="mt-4 block text-sm text-fg/80">
            Numbers without a country code are from
            <select value={home} onChange={(e) => setHome(e.target.value)} disabled={progress !== null} className={`mt-1.5 ${selectClass}`}>
              <option value="">Not sure, or mixed</option>
              {COUNTRY_OPTIONS.map((c) => (
                <option key={c.iso} value={c.iso}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
          <p className="mt-2 text-xs text-fg/60">
            In a spreadsheet, keep the header row so ID numbers aren’t mistaken for phones.
          </p>
        </ListInput>

        {/* Results */}
        <div className="rounded-2xl border border-fg/10 bg-ink-800/60 p-4 backdrop-blur sm:p-5">
          {!result ? (
            <EmptyResults title="Sorted numbers" icon="📱">
              Groups numbers by country and by mobile or landline, removes duplicates and writes them all the same way.
            </EmptyResults>
          ) : (
            <div className="animate-fade-in">
              <h2 className="text-sm font-semibold uppercase tracking-wide text-fg/60">Sorted numbers</h2>
              <p className="mt-1" aria-live="polite">
                <span className="text-3xl font-bold tabular-nums text-fg">{keptCount.toLocaleString()}</span>{" "}
                <span className="text-sm text-fg/60">
                  of {total.toLocaleString()} · {result.duplicates.toLocaleString()} duplicate
                  {result.duplicates === 1 ? "" : "s"} removed
                </span>
              </p>
              {result.columns.length > 0 && (
                <p className="mt-1 break-words text-xs text-fg/60">
                  Read from the column{result.columns.length > 1 ? "s" : ""} {result.columns.map((c) => `“${c}”`).join(", ")}
                </p>
              )}

              <label className="mb-2 mt-3 block text-sm text-fg/80">
                Write them as
                <select
                  value={format.id}
                  onChange={(e) => setFormat(FORMATS.find((f) => f.id === e.target.value)!)}
                  className={`mt-1.5 tabular-nums ${selectClass}`}
                >
                  {FORMATS.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.write(sample) + f.label}
                    </option>
                  ))}
                </select>
              </label>
              <ExportButtons
                disabled={!keptCount}
                copied={copied === "kept"}
                onCopy={() => copy("kept", keptNumbers())}
                files={{
                  TXT: () => downloadText(`mailsift-phones_${fileStamp()}.txt`, keptNumbers()),
                  CSV: () => downloadCsv(`mailsift-phones_${fileStamp()}.csv`, table()),
                  XLSX: downloadXlsx,
                }}
              />

              {lineCounts.size > 0 && (
                <div className="mt-4 flex flex-wrap gap-2" role="group" aria-label="Kinds of number to keep">
                  {LINES.filter((l) => lineCounts.has(l.id)).map((l) => {
                    const on = !offLines.has(l.id);
                    return (
                      <button
                        key={l.id}
                        type="button"
                        aria-pressed={on}
                        onClick={() => setOffLines(new Set(on ? [...offLines, l.id] : [...offLines].filter((id) => id !== l.id)))}
                        className={`min-h-11 rounded-full border px-4 text-sm transition active:scale-[0.98] sm:min-h-9 sm:px-3 ${
                          on ? "border-brand-400/60 bg-brand-500/15 text-fg/90" : "border-fg/15 text-fg/60 line-through hover:bg-fg/5"
                        }`}
                      >
                        {l.label} · {lineCounts.get(l.id)!.toLocaleString()}
                      </button>
                    );
                  })}
                </div>
              )}

              <div className="mt-3 flex flex-wrap items-center justify-between gap-x-2">
                <p className="text-xs text-fg/60">Tick what to keep. Tap a group to see its numbers.</p>
                {groups.length > 1 && (
                  <button
                    type="button"
                    onClick={() => setOffCountries(new Set(keptGroups.length ? groups.map((g) => g.id) : []))}
                    className="link-btn -mx-2 text-brand-400 light:text-brand-600 hover:text-brand-400/80"
                  >
                    {keptGroups.length ? "Untick all" : "Tick all"}
                  </button>
                )}
              </div>
              <ul className="scroll-slim -mr-2 mt-1 max-h-96 space-y-2 overflow-y-auto pr-2">
                {groups.map((g) => (
                  <GroupRow
                    key={g.id}
                    label={g.label}
                    color={g.color}
                    count={g.rows.length}
                    kept={!offCountries.has(g.id)}
                    onKeep={(on) => setOffCountries(new Set(on ? [...offCountries].filter((id) => id !== g.id) : [...offCountries, g.id]))}
                    open={open === g.id}
                    onOpen={() => toggle(g.id)}
                  />
                ))}
                {problems.map((p) => (
                  <GroupRow key={p.id} label={p.label} hint={p.hint} color={p.color} count={p.rows.length} kept={false} open={open === p.id} onOpen={() => toggle(p.id)} />
                ))}
              </ul>
              <p className="mt-3 text-xs text-fg/60">
                This checks how each number is built. It can’t tell whether the line is in use.
                {lineCounts.has("either") && " US and Canadian numbers don’t show whether they are mobile."}
              </p>
            </div>
          )}
        </div>
      </div>

      {shown && (
        <GroupList
          key={shown.id}
          label={shown.label}
          color={shown.color}
          rows={shown.rows}
          copied={copied === shown.id}
          onCopy={() => copy(shown.id, numbers(shown.rows))}
        >
          {(r) => (
            <>
              <span className="min-w-0 break-all tabular-nums text-fg/90">{format.write(r)}</span>
              <span className="shrink-0 text-xs text-fg/60">{lineLabel(r.line)}</span>
            </>
          )}
        </GroupList>
      )}
      {shownProblem && (
        <GroupList
          key={shownProblem.id}
          label={shownProblem.label}
          color={shownProblem.color}
          rows={shownProblem.rows}
          copied={copied === shownProblem.id}
          onCopy={() => copy(shownProblem.id, shownProblem.rows.map((r) => r.raw).join("\n"))}
        >
          {(r) => (
            <>
              <span className="min-w-0 break-all tabular-nums text-fg/90">{r.raw}</span>
              {r.why && <span className="shrink-0 text-xs text-fg/60">{r.why}</span>}
            </>
          )}
        </GroupList>
      )}
    </div>
  );
}
