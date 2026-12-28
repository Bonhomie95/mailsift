"use client";

import { useState } from "react";
import { cleanList, type CleanResult, type CleanRow, type Group } from "@/lib/clean";
import { downloadCsv, downloadText, fileStamp } from "@/lib/exportUtils";
import { EMPTY_LIST, EmptyResults, ExportButtons, GroupList, GroupRow, ListInput, hasInput, redraw, sameInput, sourceText, useCopy } from "./ListTool";

const GROUPS: { id: Group; label: string; hint: string; color: string }[] = [
  { id: "business", label: "Business", hint: "Company domains", color: "#6d5efc" },
  { id: "personal", label: "Personal", hint: "Gmail, Outlook…", color: "#38bdf8" },
  { id: "team", label: "Team inboxes", hint: "info@, sales@, support@…", color: "#eab308" },
  { id: "typo", label: "Misspelled", hint: "Domain corrected", color: "#10b981" },
  { id: "throwaway", label: "Throwaway", hint: "Temporary inboxes", color: "#f97316" },
  { id: "broken", label: "Broken", hint: "Can’t receive email", color: "#ef4444" },
];

const address = (r: CleanRow) => r.fix ?? r.email;
const addresses = (rows: CleanRow[]) => rows.map(address).join("\n");

export default function ListCleaner() {
  const [input, setInput] = useState(EMPTY_LIST);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<(CleanResult & { from: typeof input }) | null>(null);
  const [keep, setKeep] = useState<Set<Group>>(new Set<Group>(["business", "personal", "team", "typo"]));
  const [open, setOpen] = useState<Group | null>(null);
  const { copied, copy } = useCopy(setError);

  async function clean() {
    setError(null);
    setOpen(null);
    setProgress(0);
    try {
      // The provider rules already list hundreds of personal mailbox domains.
      const { SEED_PROVIDERS } = await import("@/lib/providers-seed");
      const cleaned = await cleanList(
        sourceText(input),
        SEED_PROVIDERS.flatMap((p) => p.domainPatterns ?? []),
        (share) => {
          setProgress(share);
          return redraw();
        },
      );
      const found = GROUPS.some((g) => cleaned.groups[g.id].length);
      setResult(found ? { ...cleaned, from: input } : null);
      if (!found) setError("No email addresses found. Paste a list or upload a file.");
    } catch {
      setError("Something went wrong. Check your connection and try again.");
    } finally {
      setProgress(null);
    }
  }

  const keptGroups = GROUPS.filter((g) => keep.has(g.id));
  const kept = () => keptGroups.flatMap((g) => result!.groups[g.id]);
  const count = (id: Group) => result?.groups[id].length ?? 0;
  const total = GROUPS.reduce((n, g) => n + count(g.id), 0);
  const keptCount = keptGroups.reduce((n, g) => n + count(g.id), 0);
  const shown = GROUPS.find((g) => g.id === open);

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1.1fr_0.9fr]">
        <ListInput
          input={input}
          onInput={setInput}
          label="Emails to clean"
          placeholder={"Paste emails, or whole rows from a spreadsheet...\n\njane@acme.com, bob@gmial.com\ninfo@example.org; test@mailinator.com"}
          verbs={{ run: "Clean list", again: "Clean again", busy: "Cleaning…" }}
          progress={progress}
          stale={!!result && progress === null && hasInput(input) && !sameInput(result.from, input)}
          error={error}
          onError={setError}
          onRun={clean}
          onClear={() => {
            setInput(EMPTY_LIST);
            setResult(null);
            setOpen(null);
            setError(null);
          }}
          canClear={hasInput(input) || !!result}
        />

        {/* Results */}
        <div className="rounded-2xl border border-fg/10 bg-ink-800/60 p-4 backdrop-blur sm:p-5">
          {!result ? (
            <EmptyResults title="Clean list" icon="🧹">
              Removes duplicates, fixes misspelled domains and takes out broken and throwaway addresses.
            </EmptyResults>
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
              <div className="my-3">
                <ExportButtons
                  disabled={!keptCount}
                  copied={copied === "kept"}
                  onCopy={() => copy("kept", addresses(kept()))}
                  files={{
                    TXT: () => downloadText(`mailsift-clean_${fileStamp()}.txt`, addresses(kept())),
                    CSV: () =>
                      downloadCsv(`mailsift-clean_${fileStamp()}.csv`, [
                        ["email", "type", "original"],
                        ...keptGroups.flatMap((g) =>
                          result.groups[g.id].map((r) => [address(r), g.label, r.fix ? r.email : ""]),
                        ),
                      ]),
                  }}
                />
              </div>

              <p className="mb-2 text-xs text-fg/60">Tick what to keep. Tap a group to see its addresses.</p>
              <ul className="space-y-2">
                {GROUPS.map((g) => (
                  <GroupRow
                    key={g.id}
                    {...g}
                    count={count(g.id)}
                    kept={keep.has(g.id)}
                    onKeep={
                      g.id === "broken"
                        ? undefined
                        : (on) => setKeep(new Set(on ? [...keep, g.id] : [...keep].filter((id) => id !== g.id)))
                    }
                    open={open === g.id}
                    onOpen={() => setOpen(open === g.id ? null : g.id)}
                  />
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

      {shown && result && (
        <GroupList
          key={shown.id}
          label={shown.label}
          color={shown.color}
          rows={result.groups[shown.id]}
          copied={copied === shown.id}
          onCopy={() => copy(shown.id, addresses(result.groups[shown.id]))}
        >
          {(r) => (
            <>
              <span className={`min-w-0 break-all ${r.fix ? "text-fg/60 line-through" : "text-fg/90"}`}>{r.email.slice(0, 200)}</span>
              {r.fix && <span className="min-w-0 break-all text-fg/90 sm:text-right">{r.fix}</span>}
              {r.why && <span className="shrink-0 text-xs text-fg/60">{r.why}</span>}
            </>
          )}
        </GroupList>
      )}
    </div>
  );
}
