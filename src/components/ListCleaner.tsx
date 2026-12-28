"use client";

import { useEffect, useRef, useState } from "react";
import { cleanList, type CleanResult, type CleanRow, type Group } from "@/lib/clean";
import { downloadCsv, downloadText, fileStamp, readFileToText } from "@/lib/exportUtils";
import { clampPage } from "@/lib/paging";
import Pagination from "./Pagination";
import Spinner from "./Spinner";

const PAGE = 50;

const GROUPS: { id: Group; label: string; hint: string; color: string }[] = [
  { id: "business", label: "Business", hint: "Company domains", color: "#6d5efc" },
  { id: "personal", label: "Personal", hint: "Gmail, Outlook…", color: "#38bdf8" },
  { id: "team", label: "Team inboxes", hint: "info@, sales@, support@…", color: "#eab308" },
  { id: "typo", label: "Misspelled", hint: "Domain corrected", color: "#10b981" },
  { id: "throwaway", label: "Throwaway", hint: "Temporary inboxes", color: "#f97316" },
  { id: "broken", label: "Broken", hint: "Can’t receive email", color: "#ef4444" },
];

const address = (r: CleanRow) => r.fix ?? r.email;

export default function ListCleaner() {
  const [text, setText] = useState("");
  // Kept out of the text box: a big file would freeze it.
  const [file, setFile] = useState<{ name: string; text: string } | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<(CleanResult & { text: string; file: typeof file }) | null>(null);
  const [keep, setKeep] = useState<Set<Group>>(new Set<Group>(["business", "personal", "team", "typo"]));
  const [open, setOpen] = useState<{ id: Group; page: number } | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const busy = progress !== null;
  const hasInput = !!file || text.trim().length > 0;

  async function handleFile(f: File) {
    setError(null);
    try {
      setFile({ name: f.name, text: await readFileToText(f) });
    } catch {
      setError("Could not read that file. Try CSV, TXT, or XLSX.");
    }
  }

  async function clean() {
    setError(null);
    setOpen(null);
    setProgress(0);
    try {
      // The provider rules already list hundreds of personal mailbox domains.
      const { SEED_PROVIDERS } = await import("@/lib/providers-seed");
      const cleaned = await cleanList(
        file ? `${text}\n${file.text}` : text,
        SEED_PROVIDERS.flatMap((p) => p.domainPatterns ?? []),
        (share) => {
          setProgress(share);
          // Hidden tabs get slow timers and have nothing to redraw.
          if (!document.hidden) return new Promise((r) => setTimeout(r));
        },
      );
      const found = GROUPS.some((g) => cleaned.groups[g.id].length);
      setResult(found ? { ...cleaned, text, file } : null);
      if (!found) setError("No email addresses found. Paste a list or upload a file.");
    } catch {
      setError("Something went wrong. Check your connection and try again.");
    } finally {
      setProgress(null);
    }
  }

  function clearAll() {
    setText("");
    setFile(null);
    setResult(null);
    setOpen(null);
    setError(null);
  }

  async function copy(id: string, rows: CleanRow[]) {
    try {
      await navigator.clipboard.writeText(rows.map(address).join("\n"));
      setCopied(id);
      setTimeout(() => setCopied(null), 1500);
    } catch {
      setError("Your browser blocked copying. Download the list instead.");
    }
  }

  const kept = () => GROUPS.filter((g) => keep.has(g.id)).flatMap((g) => result!.groups[g.id]);

  function downloadKeptCsv() {
    const rows = GROUPS.filter((g) => keep.has(g.id)).flatMap((g) =>
      result!.groups[g.id].map((r) => [address(r), g.label, r.fix ? r.email : ""]),
    );
    downloadCsv(`mailsift-clean_${fileStamp()}.csv`, [["email", "type", "original"], ...rows]);
  }

  useEffect(() => {
    if (open?.id) listRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [open?.id]);

  const count = (id: Group) => result?.groups[id].length ?? 0;
  const total = GROUPS.reduce((n, g) => n + count(g.id), 0);
  const keptCount = GROUPS.reduce((n, g) => n + (keep.has(g.id) ? count(g.id) : 0), 0);
  const stale = !!result && !busy && hasInput && (result.text !== text || result.file !== file);

  const shown = open && GROUPS.find((g) => g.id === open.id)!;
  const shownRows = open && result ? result.groups[open.id] : [];
  const page = clampPage(open?.page ?? 1, shownRows.length, PAGE);

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1.1fr_0.9fr]">
        {/* Input */}
        <div className="rounded-2xl border border-fg/10 bg-ink-800/60 p-4 backdrop-blur sm:p-5">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-fg/60">Your list</h2>
            <span className="text-xs text-fg/60">Stays in your browser</span>
          </div>

          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragOver(false);
              const f = e.dataTransfer.files?.[0];
              if (f) handleFile(f);
            }}
            className={`rounded-xl border-2 border-dashed transition ${
              dragOver ? "border-brand-400 bg-brand-500/10" : "border-fg/10"
            }`}
          >
            <textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if ((e.metaKey || e.ctrlKey) && e.key === "Enter" && hasInput && !busy) {
                  e.preventDefault();
                  clean();
                }
              }}
              aria-label="Emails to clean"
              placeholder={"Paste emails, or whole rows from a spreadsheet...\n\njane@acme.com, bob@gmial.com\ninfo@example.org; test@mailinator.com"}
              className="h-56 w-full resize-none rounded-xl bg-transparent p-4 text-base text-fg/90 outline-none placeholder:text-fg/40 sm:text-sm"
            />
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1">
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="min-h-11 rounded-lg border border-fg/15 bg-fg/5 px-4 text-sm text-fg/80 transition hover:bg-fg/10 active:scale-[0.98] sm:min-h-10"
            >
              📎&ensp;{file ? "Change file" : "Upload file"}
            </button>
            <input
              ref={fileRef}
              type="file"
              accept=".csv,.txt,.tsv,.xls,.xlsx,.xlsm,.ods,text/plain"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) handleFile(f);
                e.target.value = "";
              }}
            />
            {file ? (
              <span className="flex min-w-0 items-center text-xs text-fg/70">
                <span className="truncate">{file.name}</span>
                <button type="button" onClick={() => setFile(null)} disabled={busy} className="link-btn text-fg/60 hover:text-fg">
                  Remove
                </button>
              </span>
            ) : (
              <span className="ml-auto text-xs text-fg/60">CSV · TXT · XLSX</span>
            )}
          </div>

          {error && (
            <p role="alert" className="mt-3 text-sm text-red-300 light:text-red-700">
              {error}
            </p>
          )}

          <div className="mt-4 flex gap-3">
            <button
              type="button"
              onClick={clean}
              disabled={busy || !hasInput}
              className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-brand-500 to-indigo-500 px-4 py-3 font-semibold text-white shadow-lg shadow-brand-500/20 transition hover:from-brand-400 hover:to-indigo-400 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {busy && <Spinner className="h-4 w-4" />}
              {busy ? `Cleaning… ${Math.round(progress * 100)}%` : stale ? "Clean again" : "Clean list"}
            </button>
            <button
              type="button"
              onClick={clearAll}
              disabled={busy || (!hasInput && !result)}
              className="rounded-xl border border-fg/15 bg-fg/5 px-5 py-3 text-sm font-medium text-fg/70 transition hover:bg-fg/10 disabled:cursor-not-allowed disabled:opacity-40"
            >
              Clear
            </button>
          </div>
          {stale && (
            <p className="mt-2 text-center text-xs text-amber-300 light:text-amber-700">
              Your list changed. Clean it again to update the results.
            </p>
          )}
        </div>

        {/* Results */}
        <div className="rounded-2xl border border-fg/10 bg-ink-800/60 p-4 backdrop-blur sm:p-5">
          {!result ? (
            <>
              <h2 className="text-sm font-semibold uppercase tracking-wide text-fg/60">Clean list</h2>
              <div className="flex h-56 flex-col items-center justify-center text-center text-sm text-fg/60">
                <div className="mb-2 text-3xl" aria-hidden>
                  🧹
                </div>
                Removes duplicates, fixes misspelled domains and
                <br className="hidden sm:block" /> takes out broken and throwaway addresses.
              </div>
            </>
          ) : (
            <div className="animate-fade-in">
              <h2 className="text-sm font-semibold uppercase tracking-wide text-fg/60">Clean list</h2>
              <p className="mt-1" aria-live="polite">
                <span className="text-3xl font-bold tabular-nums text-fg">{keptCount.toLocaleString()}</span>{" "}
                <span className="text-sm text-fg/60">
                  of {(total + result.duplicates).toLocaleString()} · {result.duplicates.toLocaleString()} duplicate
                  {result.duplicates === 1 ? "" : "s"} removed
                </span>
              </p>
              <div className="mb-3 mt-3 flex gap-2">
                <button
                  type="button"
                  onClick={() => copy("kept", kept())}
                  disabled={!keptCount}
                  className="min-h-11 flex-1 rounded-lg bg-brand-500 px-4 text-sm font-semibold text-white transition hover:bg-brand-600 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40 sm:min-h-10"
                >
                  {copied === "kept" ? "✓ Copied" : "Copy"}
                </button>
                {(["TXT", "CSV"] as const).map((kind) => (
                  <button
                    key={kind}
                    type="button"
                    disabled={!keptCount}
                    onClick={() =>
                      kind === "CSV"
                        ? downloadKeptCsv()
                        : downloadText(`mailsift-clean_${fileStamp()}.txt`, kept().map(address).join("\n"))
                    }
                    aria-label={`Download the clean list as ${kind}`}
                    className="min-h-11 flex-1 rounded-lg border border-fg/15 bg-fg/5 px-4 text-sm text-fg/80 transition hover:bg-fg/10 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40 sm:min-h-10"
                  >
                    ⬇ {kind}
                  </button>
                ))}
              </div>

              <p className="mb-2 text-xs text-fg/60">Tick what to keep. Tap a group to see its addresses.</p>
              <ul className="space-y-2">
                {GROUPS.map((g) => (
                  <li
                    key={g.id}
                    className={`flex items-center rounded-xl border transition-colors ${
                      open?.id === g.id ? "border-brand-400/60 bg-brand-500/10" : "border-fg/10 bg-fg/[0.03] hover:bg-fg/[0.06]"
                    }`}
                  >
                    <label className="grid min-h-14 w-11 shrink-0 cursor-pointer place-items-center">
                      <input
                        type="checkbox"
                        checked={keep.has(g.id)}
                        disabled={g.id === "broken"}
                        onChange={(e) => {
                          const next = new Set(keep);
                          if (e.target.checked) next.add(g.id);
                          else next.delete(g.id);
                          setKeep(next);
                        }}
                        aria-label={`Keep ${g.label}`}
                        className="h-4 w-4 accent-brand-500 disabled:opacity-40"
                      />
                    </label>
                    <button
                      type="button"
                      disabled={!count(g.id)}
                      aria-expanded={open?.id === g.id}
                      onClick={() => setOpen(open?.id === g.id ? null : { id: g.id, page: 1 })}
                      className="flex min-h-14 min-w-0 flex-1 items-center gap-2.5 rounded-r-xl py-2 pr-3 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-400 disabled:opacity-50"
                    >
                      <span className="h-3 w-3 shrink-0 rounded-full" style={{ backgroundColor: g.color }} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium text-fg/90">{g.label}</span>
                        <span className="block truncate text-xs text-fg/60">{g.hint}</span>
                      </span>
                      <span className="text-sm font-semibold tabular-nums text-fg/90">{count(g.id).toLocaleString()}</span>
                    </button>
                  </li>
                ))}
              </ul>
              <p className="mt-3 text-xs text-fg/60">
                This checks how each address is written. It can’t tell whether the mailbox exists, and new throwaway
                services can slip through.
              </p>
            </div>
          )}
        </div>
      </div>

      {/* Addresses in the open group */}
      {shown && (
        <div ref={listRef} className="animate-fade-up rounded-2xl border border-fg/10 bg-ink-800/60 p-4 backdrop-blur sm:p-5">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-x-2">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-fg/90">
              <span className="h-3 w-3 rounded-full" style={{ backgroundColor: shown.color }} />
              {shown.label} · {shownRows.length.toLocaleString()}
            </h3>
            <button
              type="button"
              onClick={() => copy(shown.id, shownRows)}
              className="link-btn -mx-2 text-brand-400 light:text-brand-600 hover:text-brand-400/80"
            >
              {copied === shown.id ? "✓ Copied" : "⧉ Copy these"}
            </button>
          </div>
          <ul key={`${shown.id}-${page}`} className="scroll-slim max-h-96 animate-fade-in divide-y divide-fg/5 overflow-y-auto rounded-lg border border-fg/5">
            {shownRows.slice((page - 1) * PAGE, page * PAGE).map((r) => (
              <li key={r.email} className="flex flex-col gap-x-3 px-3 py-2 text-sm sm:flex-row sm:items-baseline sm:justify-between">
                <span className={`min-w-0 break-all ${r.fix ? "text-fg/60 line-through" : "text-fg/90"}`}>{r.email.slice(0, 200)}</span>
                {r.fix && <span className="min-w-0 break-all text-fg/90 sm:text-right">{r.fix}</span>}
                {r.why && <span className="shrink-0 text-xs text-fg/60">{r.why}</span>}
              </li>
            ))}
          </ul>
          <div className="mt-3">
            <Pagination
              label={shown.label}
              page={page}
              size={PAGE}
              total={shownRows.length}
              onPage={(p) => setOpen({ id: shown.id, page: p })}
            />
          </div>
        </div>
      )}
    </div>
  );
}
