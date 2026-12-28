"use client";

import { useEffect, useRef, useState } from "react";
import Pagination from "@/components/Pagination";
import Spinner from "@/components/Spinner";
import { api, cardCls, Icon, quietBtn, type Notify } from "./ui";

interface Suggestion {
  id: string;
  value: string;
  note: string | null;
  email: string | null;
  created_at: string;
}

interface Loaded {
  /** Which list these rows are; differs from the chosen one while it loads. */
  handled: boolean;
  rows: Suggestion[];
  page: number;
  size: number;
  open: number;
  done: number;
}

export default function Suggestions({
  dbConfigured,
  onOpenCount,
  notify,
}: {
  dbConfigured: boolean;
  /** Tells the tab how many suggestions still need a look. */
  onOpenCount: (n: number) => void;
  notify: Notify;
}) {
  // A new object on every change, so "reload" is just asking for the same view again.
  const [view, setView] = useState({ handled: false, page: 1 });
  const [data, setData] = useState<Loaded | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const top = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let stale = false; // a slow answer must not replace a newer one
    setLoading(true);
    api(`/api/admin/suggestions?handled=${view.handled}&page=${view.page}`).then((res) => {
      if (stale) return;
      setLoading(false);
      if (!res.ok) return setError(res.data.error || "Couldn’t load the suggestions.");
      setError(null);
      setData({ ...res.data, handled: view.handled });
      onOpenCount(res.data.open);
    });
    return () => {
      stale = true;
    };
  }, [view, onOpenCount]);

  function goTo(page: number) {
    setView({ ...view, page });
    // The pager sits below the list, so bring the start of the new page into view.
    if ((top.current?.getBoundingClientRect().top ?? 0) < 0) top.current?.scrollIntoView({ block: "start" });
  }

  async function mark(s: Suggestion, handled: boolean) {
    setBusyId(s.id);
    const res = await api("/api/admin/suggestions", "PATCH", { id: s.id, handled });
    setBusyId(null);
    if (!res.ok) return notify(res.data.error || "Couldn’t update the suggestion. Try again.", "error");
    notify(handled ? "Marked as done." : "Moved back to New.");
    setView((v) => ({ ...v }));
  }

  if (!dbConfigured)
    return (
      <section className={cardCls} aria-label="Suggestions">
        <p className="rounded-xl border border-dashed border-fg/15 px-4 py-10 text-center text-sm text-fg/70">
          Suggestions need Supabase, which isn’t connected.
        </p>
      </section>
    );

  return (
    <section className={cardCls} aria-label="Suggestions" aria-busy={loading}>
      <div ref={top} className="scroll-mt-24" />
      <div className="mb-4 flex items-center gap-2" role="group" aria-label="Show suggestions">
        {([false, true] as const).map((handled) => (
          <button
            key={String(handled)}
            type="button"
            aria-pressed={view.handled === handled}
            onClick={() => setView({ handled, page: 1 })}
            className={`inline-flex min-h-11 items-center gap-1.5 rounded-full border px-3 text-sm transition duration-150 active:scale-95 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-400 sm:min-h-8 ${
              view.handled === handled
                ? "border-brand-400 bg-brand-500/15 text-fg"
                : "border-fg/15 text-fg/70 hover:border-fg/30 hover:text-fg"
            }`}
          >
            {handled ? "Done" : "New"}
            {data && <span className="text-xs tabular-nums text-fg/60">{handled ? data.done : data.open}</span>}
          </button>
        ))}
        {loading && <Spinner className="ml-1 h-4 w-4 text-fg/60" />}
      </div>

      {error ? (
        <div role="alert" className="animate-fade-in rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-5 text-center">
          <p className="text-sm text-red-200 light:text-red-800">{error}</p>
          <button type="button" onClick={() => setView({ ...view })} className={`${quietBtn} mt-3 border border-fg/15`}>
            Try again
          </button>
        </div>
      ) : !data ? (
        <div className="space-y-2">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-16 animate-pulse rounded-xl bg-fg/[0.06]" />
          ))}
        </div>
      ) : data.rows.length === 0 ? (
        <p className="animate-fade-in rounded-xl border border-dashed border-fg/15 px-4 py-10 text-center text-sm text-fg/70">
          {data.handled ? "Nothing marked as done yet." : "No new suggestions."}
        </p>
      ) : (
        <ul className={`space-y-2 transition-opacity duration-150 ${loading ? "opacity-50" : ""}`}>
          {data.rows.map((s, i) => (
            <li
              key={s.id}
              className="flex animate-fade-up items-start gap-3 rounded-xl border border-fg/10 bg-fg/[0.02] px-3 py-2"
              style={{ animationDelay: `${i * 20}ms` }}
            >
              <div className="min-w-0 flex-1 py-1">
                <p className="break-all font-mono text-sm text-fg/90">{s.value}</p>
                {s.note && <p className="mt-1 whitespace-pre-wrap break-words text-sm text-fg/70">{s.note}</p>}
                <p className="mt-1 break-words text-xs text-fg/60">
                  {new Date(s.created_at).toLocaleDateString()}
                  {s.email && ` · ${s.email}`}
                </p>
              </div>
              <button type="button" onClick={() => mark(s, !data.handled)} disabled={busyId !== null || loading} className={`${quietBtn} shrink-0 border border-fg/15`}>
                {busyId === s.id ? <Spinner /> : !data.handled && <Icon name="check" />}
                {data.handled ? "Reopen" : "Done"}
              </button>
            </li>
          ))}
        </ul>
      )}

      {data && !error && (
        <div className="mt-4">
          <Pagination label="Suggestions" page={data.page} size={data.size} total={data.handled ? data.done : data.open} onPage={goTo} />
        </div>
      )}
    </section>
  );
}
