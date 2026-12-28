"use client";

import { useCallback, useEffect, useState } from "react";
import Spinner from "@/components/Spinner";
import ThemeToggle from "@/components/ThemeToggle";
import ApiKeys, { type ApiKeyRow } from "./ApiKeys";
import Providers, { type ProviderRow } from "./Providers";
import Suggestions from "./Suggestions";
import { api, Icon, inputCls, primaryBtn, quietBtn, type Notify } from "./ui";

type Tab = "providers" | "keys" | "suggestions";

export default function AdminPage() {
  // null = still checking the session
  const [authed, setAuthed] = useState<boolean | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [dbConfigured, setDbConfigured] = useState(true);
  const [providers, setProviders] = useState<ProviderRow[]>([]);
  const [keys, setKeys] = useState<ApiKeyRow[]>([]);
  const [openSuggestions, setOpenSuggestions] = useState(0);
  const [tab, setTab] = useState<Tab>("providers");
  const [toast, setToast] = useState<{ text: string; kind: "ok" | "error" } | null>(null);

  const notify: Notify = useCallback((text, kind = "ok") => setToast({ text, kind }), []);

  // Good news leaves by itself; errors stay until dismissed.
  useEffect(() => {
    if (toast?.kind !== "ok") return;
    const t = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(t);
  }, [toast]);

  const refresh = useCallback(async () => {
    setLoadError(null);
    const [p, k] = await Promise.all([api("/api/admin/providers"), api("/api/admin/keys")]);
    if (p.status === 401) return setAuthed(false);
    if (!p.ok) return setLoadError(p.data.error || "Couldn’t load the providers.");
    setDbConfigured(p.data.dbConfigured);
    setProviders(p.data.providers);
    if (k.ok) setKeys(k.data.keys || []);
    else notify(`Couldn’t load the API keys. ${k.data.error || "Try again."}`, "error");
    setAuthed(true);
  }, [notify]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  async function logout() {
    const res = await api("/api/admin/login", "DELETE");
    if (!res.ok) return notify(res.data.error || "Couldn’t log you out. Try again.", "error");
    setAuthed(false);
  }

  if (authed === false) return <Login onDone={refresh} />;

  const tabs: { id: Tab; label: string; count: number }[] = [
    { id: "providers", label: "Providers", count: providers.length },
    { id: "keys", label: "API keys", count: keys.filter((k) => k.active).length },
    { id: "suggestions", label: "Suggestions", count: openSuggestions },
  ];

  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-20 border-b border-fg/10 bg-ink-950/80 backdrop-blur-md">
        <div className="mx-auto flex max-w-5xl items-center gap-3 px-4 py-3 sm:px-5">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-brand-500 text-lg" aria-hidden>
            📬
          </span>
          <h1 className="min-w-0 flex-1 truncate text-lg font-bold">
            MailSift <span className="font-normal text-fg/60">Admin</span>
          </h1>
          <a href="/" aria-label="View sorter" className={`${quietBtn} max-sm:w-11 max-sm:px-0`}>
            <Icon name="grid" className="h-5 w-5 sm:h-4 sm:w-4" />
            <span className="hidden sm:inline">View sorter</span>
          </a>
          {authed && (
            <button type="button" onClick={logout} aria-label="Log out" className={`${quietBtn} max-sm:w-11 max-sm:px-0`}>
              <Icon name="out" className="h-5 w-5 sm:h-4 sm:w-4" />
              <span className="hidden sm:inline">Log out</span>
            </button>
          )}
          <ThemeToggle />
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-4 pb-28 pt-5 sm:px-5 sm:pt-8">
        {loadError && (
          <div role="alert" className="mb-5 animate-fade-in rounded-2xl border border-red-500/40 bg-red-500/10 px-4 py-5 text-center">
            <p className="text-sm text-red-200 light:text-red-800">{loadError}</p>
            <button type="button" onClick={refresh} className={`${quietBtn} mt-3 border border-fg/15`}>
              Try again
            </button>
          </div>
        )}
        {authed === null ? (
          !loadError && <Skeleton />
        ) : (
          <>
            {!dbConfigured && (
              <details className="group mb-5 animate-fade-up rounded-xl border border-amber-500/40 bg-amber-500/10 text-sm text-amber-100 light:text-amber-900">
                <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-xl px-3 py-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-400 [&::-webkit-details-marker]:hidden">
                  <Icon name="info" />
                  <span className="flex-1">Read-only: Supabase isn’t connected</span>
                  <Icon name="down" className="h-4 w-4 transition-transform duration-200 group-open:rotate-180" />
                </summary>
                <p className="px-3 pb-3 pl-9 opacity-90">
                  You can browse the built-in rules. To add or edit providers and API keys, set{" "}
                  <code className="break-words">SUPABASE_URL</code> and <code className="break-words">SUPABASE_SERVICE_ROLE_KEY</code>.
                </p>
              </details>
            )}

            <div role="tablist" aria-label="Admin sections" className="mb-4 flex rounded-xl border border-fg/10 bg-fg/[0.03] p-1 sm:inline-flex">
              {tabs.map((t) => (
                <button
                  key={t.id}
                  role="tab"
                  aria-selected={tab === t.id}
                  onClick={() => setTab(t.id)}
                  className={`flex min-h-11 flex-auto items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-1 text-sm font-medium transition duration-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-400 sm:min-h-9 sm:gap-2 sm:px-4 ${
                    tab === t.id ? "bg-brand-500 text-white shadow" : "text-fg/70 hover:text-fg"
                  }`}
                >
                  {t.label}
                  <span className="text-xs tabular-nums opacity-80">{t.count}</span>
                </button>
              ))}
            </div>

            {/* Both stay mounted, so switching tabs keeps your search, page and new key. */}
            <div role="tabpanel" hidden={tab !== "providers"} className="animate-fade-in">
              <Providers providers={providers} dbConfigured={dbConfigured} refresh={refresh} notify={notify} />
            </div>
            <div role="tabpanel" hidden={tab !== "keys"} className="animate-fade-in">
              <ApiKeys keys={keys} dbConfigured={dbConfigured} refresh={refresh} notify={notify} />
            </div>
            <div role="tabpanel" hidden={tab !== "suggestions"} className="animate-fade-in">
              <Suggestions dbConfigured={dbConfigured} onOpenCount={setOpenSuggestions} notify={notify} />
            </div>
          </>
        )}
      </main>

      <div aria-live="polite" className="pointer-events-none fixed inset-x-4 bottom-[max(1rem,env(safe-area-inset-bottom))] z-30 flex justify-center">
        {toast && (
          <div
            key={toast.text}
            className={`pointer-events-auto flex max-w-md animate-sheet-up items-center gap-2 rounded-xl border bg-ink-700 py-1 pl-4 pr-1 text-sm text-fg shadow-xl ${
              toast.kind === "error" ? "border-red-500/60" : "border-emerald-500/50"
            }`}
          >
            <Icon name={toast.kind === "error" ? "info" : "check"} className={`h-4 w-4 ${toast.kind === "error" ? "text-red-400" : "text-emerald-400 light:text-emerald-700"}`} />
            <span className="min-w-0 flex-1 py-2">{toast.text}</span>
            <button type="button" onClick={() => setToast(null)} aria-label="Dismiss" className={`${quietBtn} w-11 !px-0`}>
              <Icon name="x" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

function Skeleton() {
  return (
    <div role="status" aria-label="Loading" className="space-y-4">
      <div className="h-12 w-full animate-pulse rounded-xl bg-fg/10 sm:w-64" />
      <div className="space-y-2 rounded-2xl border border-fg/10 bg-ink-800/60 p-4 sm:p-5">
        <div className="mb-4 h-11 animate-pulse rounded-lg bg-fg/10" />
        <div className="grid gap-2 lg:grid-cols-2">
          {Array.from({ length: 12 }, (_, i) => (
            <div key={i} className="h-14 animate-pulse rounded-xl bg-fg/[0.06]" />
          ))}
        </div>
      </div>
    </div>
  );
}

function Login({ onDone }: { onDone: () => Promise<void> }) {
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    const res = await api("/api/admin/login", "POST", { password });
    if (res.ok) await onDone();
    else setError(res.data.error || "Login failed. Try again.");
    setBusy(false);
  }

  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center px-4 py-10">
      <div className="animate-fade-up rounded-2xl border border-fg/10 bg-ink-800/60 p-5 backdrop-blur sm:p-6">
        <span className="mb-4 grid h-11 w-11 place-items-center rounded-xl bg-brand-500 text-xl" aria-hidden>
          📬
        </span>
        <h1 className="text-2xl font-bold">MailSift Admin</h1>
        <p className="mb-5 mt-1 text-sm text-fg/70">Log in to manage providers and API keys.</p>
        <form onSubmit={submit} className="space-y-4">
          <div>
            <label htmlFor="admin-password" className="mb-1.5 block text-sm font-medium text-fg/80">
              Password
            </label>
            <div className="relative">
              <input
                id="admin-password"
                type={show ? "text" : "password"}
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                aria-invalid={!!error}
                aria-describedby={error ? "login-error" : undefined}
                className={`${inputCls} pr-16`}
              />
              <button
                type="button"
                onClick={() => setShow(!show)}
                aria-label={show ? "Hide password" : "Show password"}
                className="absolute right-0 top-0 h-full rounded-lg px-4 text-xs font-medium text-fg/70 hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-400"
              >
                {show ? "Hide" : "Show"}
              </button>
            </div>
          </div>
          {error && (
            <p id="login-error" role="alert" className="animate-fade-in text-sm text-red-300 light:text-red-700">
              {error}
            </p>
          )}
          <button disabled={busy} className={`${primaryBtn} w-full`}>
            {busy && <Spinner />}
            {busy ? "Logging in…" : "Log in"}
          </button>
        </form>
      </div>
      <a href="/" className={`${quietBtn} mx-auto mt-4`}>
        ← Back to sorter
      </a>
    </main>
  );
}
