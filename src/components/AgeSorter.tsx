"use client";

import { useMemo, useRef, useState } from "react";
import { NOT_CHECKED, NOT_FOUND, NO_DATE, describe, groupOf, groupsFor, type DatedDomain, type View } from "@/lib/age";
import { downloadCsv, downloadText, downloadXlsx, fileStamp } from "@/lib/exportUtils";
import { parseText } from "@/lib/parse";
import { EMPTY_LIST, EmptyResults, ExportButtons, GroupList, GroupRow, ListInput, hasInput, sameInput, sourceText, useCopy } from "./ListTool";

/** Registries are slow and block anyone who asks too much, so one press checks this many. */
const MAX_RUN = 3000;
const CHUNK = 50;

const VIEWS: { id: View; label: string }[] = [
  { id: "age", label: "Age" },
  { id: "expiry", label: "Expiry" },
];

interface Result {
  from: typeof EMPTY_LIST;
  /** What was pasted for each domain, so exports give the addresses back. */
  originals: Record<string, string[]>;
  rows: DatedDomain[];
  today: string;
}

const longDate = (d: string | null) =>
  d ? new Date(d).toLocaleDateString(undefined, { dateStyle: "medium", timeZone: "UTC" }) : "";

export default function AgeSorter() {
  const [input, setInput] = useState(EMPTY_LIST);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [view, setView] = useState<View>("age");
  const [off, setOff] = useState<Set<string>>(new Set([NO_DATE, NOT_FOUND, NOT_CHECKED]));
  const [open, setOpen] = useState<string | null>(null);
  const run = useRef<AbortController | null>(null);
  const { copied, copy } = useCopy(setError);

  /** Looks up the rows not checked yet, showing the answers as they arrive. */
  async function check(start: Result) {
    const { signal } = (run.current = new AbortController());
    const rows = new Map(start.rows.map((r) => [r.domain, r]));
    const todo = start.rows.filter((r) => r.status === "busy").slice(0, MAX_RUN);
    setError(null);
    setProgress(0);
    setResult(start);
    try {
      for (let i = 0; i < todo.length; i += CHUNK) {
        const began = performance.now();
        const res = await fetch("/api/registrar", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ domains: todo.slice(i, i + CHUNK).map((r) => r.domain) }),
          signal,
        });
        const answer = (await res.json()) as { results?: DatedDomain[]; error?: string };
        if (!answer.results) {
          setError(answer.error ?? "Something went wrong. Please try again.");
          break;
        }
        for (const r of answer.results) rows.set(r.domain, r);
        setResult({ ...start, rows: [...rows.values()] });
        setProgress(Math.min(1, (i + CHUNK) / todo.length));
        // The server takes 60 requests a minute from one visitor; stay a little under.
        const spare = 1200 - (performance.now() - began);
        if (spare > 0 && i + CHUNK < todo.length) await new Promise((r) => setTimeout(r, spare));
        if (signal.aborted) break;
      }
    } catch {
      if (!signal.aborted) setError("The connection dropped. What was checked so far is kept.");
    } finally {
      setProgress(null);
    }
  }

  function sort() {
    setOpen(null);
    const { domains, originals } = parseText(sourceText(input));
    if (!domains.length) {
      setResult(null);
      setError("No domains found. Paste a list or upload a file.");
      return;
    }
    const rows = domains.map((domain): DatedDomain => ({ domain, status: "busy", created: null, expires: null, registrar: "", registrarRaw: null }));
    check({ from: input, originals, rows, today: new Date().toISOString().slice(0, 10) });
  }

  const groups = useMemo(() => {
    if (!result) return [];
    const byGroup = new Map<string, DatedDomain[]>();
    for (const r of result.rows) {
      const id = groupOf(r, view, result.today);
      const rows = byGroup.get(id);
      if (rows) rows.push(r);
      else byGroup.set(id, [r]);
    }
    const date = (r: DatedDomain) => (view === "age" ? r.created : r.expires) ?? "";
    return groupsFor(view)
      .filter((g) => byGroup.has(g.id))
      .map((g) => ({
        ...g,
        // Newest first by age, soonest first by expiry.
        rows: byGroup.get(g.id)!.sort((a, b) => (view === "age" ? date(b).localeCompare(date(a)) : date(a).localeCompare(date(b)))),
      }));
  }, [result, view]);

  const busy = progress !== null;
  const kept = groups.filter((g) => !off.has(g.id)).flatMap((g) => g.rows);
  const waiting = groups.find((g) => g.id === NOT_CHECKED)?.rows.length ?? 0;
  const shown = groups.find((g) => g.id === open);

  /** The addresses pasted for a domain, or the domain as pasted when there were none. */
  function pasted(domain: string): string[] {
    const all = (result?.originals[domain] ?? [domain]).map((t) => t.replace(/^["'<(]+|[">')]+$/g, ""));
    const emails = all.filter((t) => t.includes("@"));
    return [...new Map((emails.length ? emails : all).map((t) => [t.toLowerCase(), t])).values()];
  }
  const lines = (rows: DatedDomain[]) => rows.flatMap((r) => pasted(r.domain)).join("\n");
  const table = () => [
    ["entry", "domain", "registered", "expires", "age", "registrar"],
    ...kept.flatMap((r) =>
      pasted(r.domain).map((entry) => [
        entry,
        r.domain,
        r.created ?? "",
        r.expires ?? "",
        describe(r, "age", result!.today).replace(/ old$/, ""),
        r.registrarRaw ? r.registrar : "",
      ]),
    ),
  ];

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1.1fr_0.9fr]">
        <ListInput
          input={input}
          onInput={setInput}
          label="Domains to sort by age"
          badge="Sends only the domains"
          placeholder={"Paste domains or emails, or whole rows from a spreadsheet...\n\njane@acme.com, example.org\nhttps://shop.example.co.uk"}
          verbs={{ run: "Sort by age", again: "Sort again", busy: "Checking…" }}
          progress={progress}
          stale={!!result && !busy && hasInput(input) && !sameInput(result.from, input)}
          error={error}
          onError={setError}
          onRun={sort}
          onStop={() => run.current?.abort()}
          onClear={() => {
            setInput(EMPTY_LIST);
            setResult(null);
            setOpen(null);
            setError(null);
          }}
          canClear={hasInput(input) || !!result}
        >
          <p className="mt-3 text-xs text-fg/60">
            Each domain is looked up at its registry, which takes time: about 100 domains every 10 seconds. You can stop
            and carry on later.
          </p>
        </ListInput>

        {/* Results */}
        <div className="rounded-2xl border border-fg/10 bg-ink-800/60 p-4 backdrop-blur sm:p-5">
          {!result ? (
            <EmptyResults title="Sorted domains" icon="🎂">
              Shows when each domain was registered and when it expires, so you can pick out new companies and lapsing
              names.
            </EmptyResults>
          ) : (
            <div className="animate-fade-in">
              <h2 className="text-sm font-semibold uppercase tracking-wide text-fg/60">Sorted domains</h2>
              <p className="mt-1">
                <span className="text-3xl font-bold tabular-nums text-fg">{kept.length.toLocaleString()}</span>{" "}
                <span className="text-sm text-fg/60">
                  of {result.rows.length.toLocaleString()} domain{result.rows.length === 1 ? "" : "s"} kept
                </span>
              </p>
              <p className="sr-only" aria-live="polite">
                {busy ? "Checking domains" : `${result.rows.length - waiting} of ${result.rows.length} domains checked`}
              </p>

              <div className="my-3">
                <ExportButtons
                  disabled={!kept.length}
                  copied={copied === "kept"}
                  onCopy={() => copy("kept", lines(kept))}
                  files={{
                    TXT: () => downloadText(`mailsift-ages_${fileStamp()}.txt`, lines(kept)),
                    CSV: () => downloadCsv(`mailsift-ages_${fileStamp()}.csv`, table()),
                    XLSX: () =>
                      downloadXlsx(`mailsift-ages_${fileStamp()}.xlsx`, "Domains", table()).catch(() =>
                        setError("Could not make the Excel file. Try CSV instead."),
                      ),
                  }}
                />
              </div>

              {waiting > 0 && !busy && (
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-400/30 bg-amber-400/10 p-3">
                  <p className="min-w-0 flex-1 basis-40 text-xs text-fg/80">
                    {waiting.toLocaleString()} not checked yet. If a registry is busy, wait a minute first.
                  </p>
                  <button
                    type="button"
                    onClick={() => check(result)}
                    className="min-h-11 rounded-lg border border-fg/15 bg-fg/5 px-4 text-sm font-medium text-fg/90 transition hover:bg-fg/10 active:scale-[0.98] sm:min-h-10"
                  >
                    {waiting > MAX_RUN ? `Check the next ${MAX_RUN.toLocaleString()}` : "Check the rest"}
                  </button>
                </div>
              )}

              <div className="mb-3 inline-flex rounded-lg border border-fg/10 bg-fg/[0.03] p-0.5 text-xs" role="group" aria-label="Group by">
                {VIEWS.map((v) => (
                  <button
                    key={v.id}
                    type="button"
                    aria-pressed={view === v.id}
                    onClick={() => {
                      setView(v.id);
                      setOpen(null);
                    }}
                    className={`min-h-11 rounded-md px-5 font-medium transition sm:min-h-8 sm:px-4 ${
                      view === v.id ? "bg-brand-500 text-white" : "text-fg/60 hover:text-fg/80"
                    }`}
                  >
                    {v.label}
                  </button>
                ))}
              </div>

              <p className="mb-2 text-xs text-fg/60">Tick what to keep. Tap a group to see its domains.</p>
              <ul className="space-y-2">
                {groups.map((g) => (
                  <GroupRow
                    key={g.id}
                    label={g.label}
                    hint={g.hint}
                    color={g.color}
                    count={g.rows.length}
                    kept={!off.has(g.id)}
                    onKeep={(on) => setOff(new Set(on ? [...off].filter((id) => id !== g.id) : [...off, g.id]))}
                    open={open === g.id}
                    onOpen={() => setOpen(open === g.id ? null : g.id)}
                  />
                ))}
              </ul>
              <p className="mt-3 text-xs text-fg/60">
                Dates aren’t available for some endings, such as .de, .eu and .it. A domain can also be older than the
                company using it now.
              </p>
            </div>
          )}
        </div>
      </div>

      {shown && result && (
        <GroupList
          key={shown.id}
          label={shown.label}
          color={shown.color}
          rows={shown.rows}
          copied={copied === shown.id}
          onCopy={() => copy(shown.id, lines(shown.rows))}
        >
          {(r) => {
            const date = longDate(view === "age" ? r.created : r.expires);
            return (
              <>
                <span className="min-w-0 break-all text-fg/90">{r.domain}</span>
                <span className="shrink-0 text-xs tabular-nums text-fg/60">
                  {date && `${date} · `}
                  {describe(r, view, result.today)}
                </span>
              </>
            );
          }}
        </GroupList>
      )}
    </div>
  );
}
