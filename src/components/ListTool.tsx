"use client";

// The parts the List Cleaner, Phone Sorter and Domain Age Sorter share: the box
// you paste into, a row per group of results, and the paged list of one group.

import { useEffect, useRef, useState, type Dispatch, type ReactNode, type SetStateAction } from "react";
import { readFileToText } from "@/lib/exportUtils";
import { clampPage } from "@/lib/paging";
import Pagination from "./Pagination";
import Spinner from "./Spinner";

const PAGE = 50;

export interface ListSource {
  text: string;
  /** Kept out of the text box: a big file would freeze it. */
  file: { name: string; text: string } | null;
}
export const EMPTY_LIST: ListSource = { text: "", file: null };
export const sameInput = (a: ListSource, b: ListSource) => a.text === b.text && a.file === b.file;
export const hasInput = (s: ListSource) => !!s.file || s.text.trim().length > 0;
// The blank line lets a header row at the top of the file be recognised.
export const sourceText = (s: ListSource) => (s.file ? `${s.text}\n\n${s.file.text}` : s.text);

/** Lets the page redraw during long work. Hidden tabs have slow timers and nothing to redraw. */
export function redraw(): Promise<void> | void {
  if (!document.hidden) return new Promise((r) => setTimeout(r));
}

/** Copy to the clipboard; `copied` is the id of what was copied, for a moment. */
export function useCopy(onError: (message: string) => void) {
  const [copied, setCopied] = useState<string | null>(null);
  async function copy(id: string, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(id);
      setTimeout(() => setCopied(null), 1500);
    } catch {
      onError("Your browser blocked copying. Download the list instead.");
    }
  }
  return { copied, copy };
}

export function ListInput({
  input,
  onInput,
  label,
  badge = "Stays in your browser",
  placeholder,
  verbs,
  progress,
  stale,
  error,
  onError,
  onRun,
  onStop,
  onClear,
  canClear,
  children,
}: {
  input: ListSource;
  onInput: Dispatch<SetStateAction<ListSource>>;
  label: string;
  /** What happens to the list, shown at the top. */
  badge?: string;
  placeholder: string;
  /** Button text: before, after a change, and while working. */
  verbs: { run: string; again: string; busy: string };
  /** 0 to 1 while working, otherwise null. */
  progress: number | null;
  /** The results no longer match what is in the box. */
  stale: boolean;
  error: string | null;
  onError: (message: string | null) => void;
  onRun: () => void;
  /** For slow work: turns Clear into Stop while it runs. */
  onStop?: () => void;
  onClear: () => void;
  canClear: boolean;
  /** Extra options, shown above the buttons. */
  children?: ReactNode;
}) {
  const [dragOver, setDragOver] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const busy = progress !== null;
  const ready = hasInput(input) && !busy;

  async function handleFile(f: File) {
    onError(null);
    try {
      const file = { name: f.name, text: await readFileToText(f) };
      onInput((prev) => ({ ...prev, file }));
    } catch {
      onError("Could not read that file. Try CSV, TXT, or XLSX.");
    }
  }

  return (
    <div className="rounded-2xl border border-fg/10 bg-ink-800/60 p-4 backdrop-blur sm:p-5">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-fg/60">Your list</h2>
        <span className="text-xs text-fg/60">{badge}</span>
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
          value={input.text}
          onChange={(e) => {
            const text = e.target.value;
            onInput((prev) => ({ ...prev, text }));
          }}
          onKeyDown={(e) => {
            if ((e.metaKey || e.ctrlKey) && e.key === "Enter" && ready) {
              e.preventDefault();
              onRun();
            }
          }}
          aria-label={label}
          placeholder={placeholder}
          className="h-56 w-full resize-none rounded-xl bg-transparent p-4 text-base text-fg/90 outline-none placeholder:text-fg/40 sm:text-sm"
        />
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1">
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          className="min-h-11 rounded-lg border border-fg/15 bg-fg/5 px-4 text-sm text-fg/80 transition hover:bg-fg/10 active:scale-[0.98] sm:min-h-10"
        >
          📎&ensp;{input.file ? "Change file" : "Upload file"}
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
        {input.file ? (
          <span className="flex min-w-0 items-center text-xs text-fg/70">
            <span className="truncate">{input.file.name}</span>
            <button
              type="button"
              onClick={() => onInput((prev) => ({ ...prev, file: null }))}
              disabled={busy}
              className="link-btn text-fg/60 hover:text-fg"
            >
              Remove
            </button>
          </span>
        ) : (
          <span className="ml-auto text-xs text-fg/60">CSV · TXT · XLSX</span>
        )}
      </div>

      {children}

      {error && (
        <p role="alert" className="mt-3 text-sm text-red-300 light:text-red-700">
          {error}
        </p>
      )}

      <div className="mt-4 flex gap-3">
        <button
          type="button"
          onClick={onRun}
          disabled={!ready}
          className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-brand-500 to-indigo-500 px-4 py-3 font-semibold text-white shadow-lg shadow-brand-500/20 transition hover:from-brand-400 hover:to-indigo-400 disabled:cursor-not-allowed disabled:opacity-40"
        >
          {busy && <Spinner className="h-4 w-4" />}
          {busy ? `${verbs.busy} ${Math.round(progress * 100)}%` : stale ? verbs.again : verbs.run}
        </button>
        <button
          type="button"
          onClick={busy && onStop ? onStop : onClear}
          disabled={busy ? !onStop : !canClear}
          className="rounded-xl border border-fg/15 bg-fg/5 px-5 py-3 text-sm font-medium text-fg/70 transition hover:bg-fg/10 disabled:cursor-not-allowed disabled:opacity-40"
        >
          {busy && onStop ? "Stop" : "Clear"}
        </button>
      </div>
      {stale && (
        <p className="mt-2 text-center text-xs text-amber-300 light:text-amber-700">
          Something changed. Press “{verbs.again}” to update the results.
        </p>
      )}
    </div>
  );
}

/** The results card before there are any results. */
export function EmptyResults({ title, icon, children }: { title: string; icon: string; children: ReactNode }) {
  return (
    <>
      <h2 className="text-sm font-semibold uppercase tracking-wide text-fg/60">{title}</h2>
      <div className="mx-auto flex h-56 max-w-xs flex-col items-center justify-center text-balance text-center text-sm text-fg/60">
        <div className="mb-2 text-3xl" aria-hidden>
          {icon}
        </div>
        {children}
      </div>
    </>
  );
}

/** A group of results: a tick to keep it, and a button that opens its list. */
export function GroupRow({
  label,
  hint,
  color,
  count,
  kept,
  onKeep,
  open,
  onOpen,
}: {
  label: string;
  hint?: string;
  color: string;
  count: number;
  kept: boolean;
  /** Left out for groups that can't be kept. */
  onKeep?: (keep: boolean) => void;
  open: boolean;
  onOpen: () => void;
}) {
  return (
    <li
      className={`flex items-center rounded-xl border transition-colors ${
        open ? "border-brand-400/60 bg-brand-500/10" : "border-fg/10 bg-fg/[0.03] hover:bg-fg/[0.06]"
      }`}
    >
      <label className={`grid w-11 shrink-0 cursor-pointer place-items-center ${hint ? "min-h-14" : "min-h-11"}`}>
        <input
          type="checkbox"
          checked={kept}
          disabled={!onKeep}
          onChange={(e) => onKeep?.(e.target.checked)}
          aria-label={`Keep ${label}`}
          className="h-4 w-4 accent-brand-500 disabled:opacity-40"
        />
      </label>
      <button
        type="button"
        disabled={!count}
        aria-expanded={open}
        onClick={onOpen}
        className={`flex min-w-0 flex-1 items-center gap-2.5 rounded-r-xl py-2 pr-3 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-400 disabled:opacity-50 ${
          hint ? "min-h-14" : "min-h-11"
        }`}
      >
        <span className="h-3 w-3 shrink-0 rounded-full" style={{ backgroundColor: color }} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium text-fg/90">{label}</span>
          {hint && <span className="block truncate text-xs text-fg/60">{hint}</span>}
        </span>
        <span className="text-sm font-semibold tabular-nums text-fg/90">{count.toLocaleString()}</span>
      </button>
    </li>
  );
}

/** What is in the open group, a page at a time. Give it a `key` per group, so each starts at page 1. */
export function GroupList<T>({
  label,
  color,
  rows,
  copied,
  onCopy,
  children,
}: {
  label: string;
  color: string;
  rows: T[];
  copied: boolean;
  onCopy: () => void;
  /** Draws one row. */
  children: (row: T) => ReactNode;
}) {
  const [wanted, setPage] = useState(1);
  const page = clampPage(wanted, rows.length, PAGE);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // Braces matter: newer browsers return a promise here, which React would call as a clean-up.
    ref.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, []);

  return (
    <div ref={ref} className="animate-fade-up rounded-2xl border border-fg/10 bg-ink-800/60 p-4 backdrop-blur sm:p-5">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-x-2">
        <h3 className="flex items-center gap-2 text-sm font-semibold text-fg/90">
          <span className="h-3 w-3 rounded-full" style={{ backgroundColor: color }} />
          {label} · {rows.length.toLocaleString()}
        </h3>
        <button
          type="button"
          onClick={onCopy}
          className="link-btn -mx-2 text-brand-400 light:text-brand-600 hover:text-brand-400/80"
        >
          {copied ? "✓ Copied" : "⧉ Copy these"}
        </button>
      </div>
      <ul key={page} className="scroll-slim max-h-96 animate-fade-in divide-y divide-fg/5 overflow-y-auto rounded-lg border border-fg/5">
        {rows.slice((page - 1) * PAGE, page * PAGE).map((row, i) => (
          <li key={i} className="flex flex-col gap-x-3 px-3 py-2 text-sm sm:flex-row sm:items-baseline sm:justify-between">
            {children(row)}
          </li>
        ))}
      </ul>
      <div className="mt-3">
        <Pagination label={label} page={page} size={PAGE} total={rows.length} onPage={setPage} />
      </div>
    </div>
  );
}

const outlined =
  "min-h-11 rounded-lg border border-fg/15 bg-fg/5 px-2 text-sm text-fg/80 transition hover:bg-fg/10 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40 sm:min-h-10";

/** Copy and download buttons for everything that is kept. */
export function ExportButtons({
  disabled,
  copied,
  onCopy,
  files,
}: {
  disabled: boolean;
  copied: boolean;
  onCopy: () => void;
  files: Record<string, () => void>;
}) {
  const kinds = Object.entries(files);
  return (
    <div className={`grid gap-2 ${kinds.length > 2 ? "grid-cols-2 sm:grid-cols-4" : "grid-cols-3"}`}>
      <button
        type="button"
        onClick={onCopy}
        disabled={disabled}
        className="min-h-11 rounded-lg bg-brand-500 px-2 text-sm font-semibold text-white transition hover:bg-brand-600 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40 sm:min-h-10"
      >
        {copied ? "✓ Copied" : "Copy"}
      </button>
      {kinds.map(([kind, download]) => (
        <button key={kind} type="button" disabled={disabled} onClick={download} aria-label={`Download as ${kind}`} className={outlined}>
          ⬇ {kind}
        </button>
      ))}
    </div>
  );
}
