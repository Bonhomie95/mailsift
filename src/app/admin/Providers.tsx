"use client";

import { useMemo, useRef, useState } from "react";
import Pagination from "@/components/Pagination";
import Spinner from "@/components/Spinner";
import { clampPage } from "@/lib/paging";
import type { ProviderRule } from "@/lib/types";
import { api, cardCls, ConfirmButton, Icon, inputCls, primaryBtn, quietBtn, type Notify } from "./ui";

export type ProviderRow = ProviderRule & { source: "seed" | "custom" };

type Filter = "all" | "mx" | "ns" | "domain" | "custom";
type Sort = "default" | "name" | "priority";

const SIZES = [12, 24, 48];
const EMPTY = { id: "", name: "", category: "", mxPatterns: "", nsPatterns: "", priority: "5", color: "#6d5efc", icon: "" };

const TESTS: Record<Filter, (p: ProviderRow) => boolean> = {
  all: () => true,
  mx: (p) => p.mxPatterns.length > 0,
  ns: (p) => p.nsPatterns.length > 0,
  domain: (p) => !!p.domainPatterns?.length,
  custom: (p) => p.source === "custom",
};

const patternsOf = (p: ProviderRow) => [...p.mxPatterns, ...p.nsPatterns, ...(p.domainPatterns ?? [])];

export default function Providers({
  providers,
  dbConfigured,
  refresh,
  notify,
}: {
  providers: ProviderRow[];
  dbConfigured: boolean;
  refresh: () => Promise<void>;
  notify: Notify;
}) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [sort, setSort] = useState<Sort>("default");
  const [size, setSize] = useState(SIZES[0]);
  const [page, setPage] = useState(1);
  const [slide, setSlide] = useState<"up" | "right" | "left">("up");
  const [openId, setOpenId] = useState<string | null>(null);

  const [form, setForm] = useState(EMPTY);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const top = useRef<HTMLDivElement>(null);

  const found = useMemo(() => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    return providers.filter((p) => {
      const text = [p.name, p.category, ...patternsOf(p)].join(" ").toLowerCase();
      return words.every((w) => text.includes(w));
    });
  }, [providers, query]);

  const list = useMemo(() => {
    const out = found.filter(TESTS[filter]);
    if (sort === "name") out.sort((a, b) => a.name.localeCompare(b.name));
    if (sort === "priority") out.sort((a, b) => b.priority - a.priority || a.name.localeCompare(b.name));
    return out;
  }, [found, filter, sort]);

  const current = clampPage(page, list.length, size);
  const rows = list.slice((current - 1) * size, current * size);

  /** Any change to what is listed goes back to page 1. */
  function relist(change: () => void) {
    change();
    setSlide("up");
    setPage(1);
    setOpenId(null);
  }

  function goTo(next: number) {
    setSlide(next > current ? "right" : "left");
    setPage(next);
    setOpenId(null);
    // The pager sits below the list, so bring the start of the new page into view.
    if ((top.current?.getBoundingClientRect().top ?? 0) < 0) top.current?.scrollIntoView({ block: "start" });
  }

  function openForm(p?: ProviderRow) {
    setFormError(null);
    if (p) {
      setForm({
        id: p.id,
        name: p.name,
        category: p.category,
        mxPatterns: p.mxPatterns.join("\n"),
        nsPatterns: p.nsPatterns.join("\n"),
        priority: String(p.priority),
        color: p.color,
        icon: p.icon ?? "",
      });
    } else if (form.id) {
      setForm(EMPTY); // was editing; otherwise keep the unfinished draft
    }
    dialog.current?.showModal();
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!form.mxPatterns.trim() && !form.nsPatterns.trim()) {
      setFormError("Add at least one MX or NS pattern, so there is something to match on.");
      return;
    }
    setFormError(null);
    setSaving(true);
    const res = await api("/api/admin/providers", "POST", form);
    setSaving(false);
    if (!res.ok) {
      setFormError(res.data.error || "Couldn’t save the provider. Try again.");
      return;
    }
    dialog.current?.close();
    notify(`Saved “${form.name}”.`);
    setForm(EMPTY);
    await refresh();
  }

  async function remove(p: ProviderRow) {
    const res = await api(`/api/admin/providers?id=${encodeURIComponent(p.id)}`, "DELETE");
    if (!res.ok) return notify(res.data.error || `Couldn’t delete “${p.name}”.`, "error");
    notify(`Deleted “${p.name}”.`);
    await refresh();
  }

  async function sync() {
    setSyncing(true);
    const res = await api("/api/admin/seed", "POST");
    setSyncing(false);
    if (!res.ok) return notify(res.data.error || "Sync failed. Try again.", "error");
    notify(`Synced ${res.data.seeded} built-in providers to the database.`);
    await refresh();
  }

  const chips: { id: Filter; label: string }[] = [
    { id: "all", label: "All" },
    { id: "mx", label: "MX" },
    { id: "ns", label: "NS" },
    { id: "domain", label: "Domain" },
    ...(dbConfigured ? [{ id: "custom" as const, label: "Editable" }] : []),
  ];
  const anim = slide === "up" ? "animate-fade-up" : slide === "right" ? "animate-from-right" : "animate-from-left";

  return (
    <section className={cardCls} aria-label="Providers">
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="relative min-w-0 flex-1 basis-full sm:basis-0">
          <Icon name="search" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-fg/50" />
          <input
            type="search"
            value={query}
            onChange={(e) => relist(() => setQuery(e.target.value))}
            placeholder="Search name or pattern"
            aria-label="Search providers"
            className={`${inputCls} pl-9 pr-11 [&::-webkit-search-cancel-button]:hidden`}
          />
          {query && (
            <button
              type="button"
              onClick={() => relist(() => setQuery(""))}
              aria-label="Clear search"
              className="absolute right-0 top-0 grid h-full w-11 animate-fade-in place-items-center rounded-lg text-fg/50 hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-400"
            >
              <Icon name="x" />
            </button>
          )}
        </div>
        {/* Without a database there is nothing to save to; the page says so above. */}
        {dbConfigured && (
          <>
            <button type="button" onClick={sync} disabled={syncing} className={`${quietBtn} flex-1 border border-fg/15 sm:flex-none`} title="Copy all built-in providers into the database so they become editable">
              {syncing && <Spinner />}
              {syncing ? "Syncing…" : "Sync built-ins"}
            </button>
            <button type="button" onClick={() => openForm()} className={`${primaryBtn} flex-1 sm:flex-none`}>
              <Icon name="plus" />
              Add provider
            </button>
          </>
        )}
      </div>

      <div className="mb-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
        <div className="flex w-full flex-wrap gap-1.5 sm:w-auto sm:gap-2" role="group" aria-label="Show providers matched by">
          {chips.map((c) => (
            <button
              key={c.id}
              type="button"
              aria-pressed={filter === c.id}
              onClick={() => relist(() => setFilter(c.id))}
              className={`inline-flex min-h-11 items-center justify-center gap-1.5 whitespace-nowrap rounded-full border px-3 text-sm transition duration-150 active:scale-95 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-400 sm:min-h-8 ${
                filter === c.id
                  ? "border-brand-400 bg-brand-500/15 text-fg"
                  : "border-fg/15 text-fg/70 hover:border-fg/30 hover:text-fg"
              }`}
            >
              {c.label}
              <span className="text-xs tabular-nums text-fg/60">{found.filter(TESTS[c.id]).length}</span>
            </button>
          ))}
        </div>
        <div className="flex w-full flex-wrap gap-2 sm:w-auto">
          <select
            value={sort}
            onChange={(e) => relist(() => setSort(e.target.value as Sort))}
            aria-label="Sort providers"
            className={`${inputCls} !w-auto flex-auto pr-8`}
          >
            <option value="default">Default order</option>
            <option value="name">Name A–Z</option>
            <option value="priority">Highest priority</option>
          </select>
          <select
            value={size}
            onChange={(e) => relist(() => setSize(Number(e.target.value)))}
            aria-label="Providers per page"
            className={`${inputCls} !w-auto flex-auto pr-8`}
          >
            {SIZES.map((n) => (
              <option key={n} value={n}>
                {n} per page
              </option>
            ))}
          </select>
        </div>
      </div>

      <div ref={top} className="scroll-mt-24" />
      {rows.length === 0 ? (
        <div className="animate-fade-in rounded-xl border border-dashed border-fg/15 px-4 py-12 text-center">
          <p className="text-sm text-fg/80">No providers match{query ? ` “${query}”` : " this filter"}.</p>
          <button type="button" onClick={() => relist(() => { setQuery(""); setFilter("all"); })} className={`${quietBtn} mt-3 border border-fg/15`}>
            Show all providers
          </button>
        </div>
      ) : (
        <ul className="grid items-start gap-2 lg:grid-cols-2">
          {rows.map((p, i) => {
            const open = openId === p.id;
            return (
              <li
                key={p.id}
                className={`${anim} min-w-0 rounded-xl border bg-fg/[0.02] transition-colors ${open ? "border-brand-400/50" : "border-fg/10 hover:border-fg/25"}`}
                style={{ animationDelay: `${Math.min(i, 12) * 20}ms` }}
              >
                <button
                  type="button"
                  onClick={() => setOpenId(open ? null : p.id)}
                  aria-expanded={open}
                  className="flex min-h-14 w-full items-center gap-3 rounded-xl px-3 py-2 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-400"
                >
                  <span className="h-3 w-3 shrink-0 rounded-full ring-1 ring-fg/20" style={{ backgroundColor: p.color }} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-fg/90">{p.name}</span>
                    <span className="block truncate text-xs text-fg/60">{patternsOf(p).join(", ") || "No patterns"}</span>
                  </span>
                  <span className="flex shrink-0 gap-1">
                    {(["mx", "ns", "domain"] as const).filter((k) => TESTS[k](p)).map((k) => (
                      <span key={k} className="rounded bg-fg/10 px-1.5 py-0.5 text-[11px] font-medium text-fg/70">
                        {k === "domain" ? "Domain" : k.toUpperCase()}
                      </span>
                    ))}
                  </span>
                  <Icon name="down" className={`h-4 w-4 text-fg/50 transition-transform duration-200 ${open ? "rotate-180" : ""}`} />
                </button>
                {open && (
                  <div className="animate-fade-in space-y-3 border-t border-fg/10 px-3 py-3">
                    <Patterns label="MX contains" items={p.mxPatterns} />
                    <Patterns label="NS contains" items={p.nsPatterns} />
                    <Patterns label="Exact domain" items={p.domainPatterns} />
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-xs text-fg/60">
                        {p.category} · priority {p.priority} · {p.source === "custom" ? "saved in database" : "built in"}
                      </p>
                      {p.source === "custom" && (
                        <div className="-mx-4 flex">
                          <button type="button" onClick={() => openForm(p)} className={quietBtn}>
                            Edit
                          </button>
                          <ConfirmButton label="Delete" confirmLabel="Tap again to delete" onConfirm={() => remove(p)} />
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      <div className="mt-4">
        <Pagination label="Providers" page={current} size={size} total={list.length} onPage={goTo} />
      </div>

      {/* A sheet from the bottom on phones, a centred box from tablet up. */}
      <dialog
        ref={dialog}
        aria-labelledby="provider-form-title"
        // mousedown, not click: dragging a text selection out of a field and letting
        // go over the backdrop would otherwise close the form. The form scrolls, not
        // the dialog, so pressing the scrollbar doesn't count as the backdrop.
        onMouseDown={(e) => e.target === e.currentTarget && dialog.current?.close()}
        className="m-0 mt-auto max-h-none w-full max-w-none overflow-hidden rounded-t-2xl border border-fg/10 bg-ink-800 text-fg shadow-2xl backdrop:bg-black/60 open:animate-sheet-up backdrop:animate-fade-in sm:m-auto sm:max-w-lg sm:rounded-2xl"
      >
        <form onSubmit={save} className="max-h-[92dvh] space-y-4 overflow-y-auto overscroll-contain p-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:p-6">
          <div className="flex items-center justify-between gap-3">
            <h2 id="provider-form-title" className="text-lg font-semibold">
              {form.id ? "Edit provider" : "Add provider"}
            </h2>
            <button type="button" onClick={() => dialog.current?.close()} aria-label="Close" className={`${quietBtn} -mr-2 w-11 !px-0`}>
              <Icon name="x" className="h-5 w-5" />
            </button>
          </div>
          <Field label="Name" required>
            <input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Namecheap Private Email" className={inputCls} />
          </Field>
          <Field label="Category" hint="Groups related providers. Leave empty to use the name.">
            <input value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} placeholder="Namecheap" className={inputCls} />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="MX patterns" hint="One per line. Matches mail servers containing this text.">
              <textarea rows={3} value={form.mxPatterns} onChange={(e) => setForm({ ...form, mxPatterns: e.target.value })} placeholder="privateemail.com" autoCapitalize="none" spellCheck={false} className={`${inputCls} font-mono`} />
            </Field>
            <Field label="NS patterns" hint="Used only when a domain has no mail server.">
              <textarea rows={3} value={form.nsPatterns} onChange={(e) => setForm({ ...form, nsPatterns: e.target.value })} placeholder="registrar-servers.com" autoCapitalize="none" spellCheck={false} className={`${inputCls} font-mono`} />
            </Field>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <Field label="Priority" hint="Higher wins a tie.">
              <input type="number" inputMode="numeric" value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value })} className={inputCls} />
            </Field>
            <Field label="Color">
              <input type="color" value={form.color} onChange={(e) => setForm({ ...form, color: e.target.value })} className={`${inputCls} cursor-pointer p-1`} />
            </Field>
          </div>
          {formError && (
            <p role="alert" className="animate-fade-in rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-sm text-red-200 light:text-red-800">
              {formError}
            </p>
          )}
          <button disabled={saving} className={`${primaryBtn} w-full`}>
            {saving && <Spinner />}
            {saving ? "Saving…" : "Save provider"}
          </button>
        </form>
      </dialog>
    </section>
  );
}

function Patterns({ label, items }: { label: string; items?: string[] }) {
  if (!items?.length) return null;
  return (
    <div>
      <p className="mb-1 text-xs text-fg/60">{label}</p>
      <div className="flex flex-wrap gap-1.5">
        {items.map((x) => (
          <code key={x} className="break-all rounded bg-fg/10 px-1.5 py-0.5 text-xs text-fg/90">
            {x}
          </code>
        ))}
      </div>
    </div>
  );
}

function Field({ label, hint, required, children }: { label: string; hint?: string; required?: boolean; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-sm font-medium text-fg/80">
        {label}
        {required && <span className="text-red-300 light:text-red-700"> *</span>}
      </span>
      {children}
      {hint && <span className="mt-1 block text-xs text-fg/60">{hint}</span>}
    </label>
  );
}
