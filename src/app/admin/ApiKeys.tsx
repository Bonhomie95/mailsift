"use client";

import { useState } from "react";
import Spinner from "@/components/Spinner";
import { api, cardCls, ConfirmButton, Icon, inputCls, primaryBtn, quietBtn, type Notify } from "./ui";

export interface ApiKeyRow {
  id: string;
  label: string;
  preview: string;
  active: boolean;
  created_at: string;
  last_used: string | null;
}

export default function ApiKeys({
  keys,
  dbConfigured,
  refresh,
  notify,
}: {
  keys: ApiKeyRow[];
  dbConfigured: boolean;
  refresh: () => Promise<void>;
  notify: Notify;
}) {
  const [label, setLabel] = useState("");
  const [busy, setBusy] = useState(false);
  const [newKey, setNewKey] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const res = await api("/api/admin/keys", "POST", { label });
    setBusy(false);
    if (!res.ok) return notify(res.data.error || "Couldn’t create the key. Try again.", "error");
    setCopied(false);
    setNewKey(res.data.key);
    setLabel("");
    await refresh();
  }

  async function revoke(k: ApiKeyRow) {
    const res = await api(`/api/admin/keys?id=${encodeURIComponent(k.id)}`, "DELETE");
    if (!res.ok) return notify(res.data.error || `Couldn’t revoke “${k.label}”.`, "error");
    notify(`Revoked “${k.label}”.`);
    await refresh();
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(newKey!);
      setCopied(true);
    } catch {
      notify("Couldn’t copy. Select the key and copy it by hand.", "error");
    }
  }

  return (
    <section className={cardCls} aria-label="API keys">
      <p className="mb-4 max-w-prose text-sm text-fg/70">
        Callers send{" "}
        <code className="break-words rounded bg-fg/10 px-1 text-xs text-fg/90">Authorization: Bearer &lt;key&gt;</code> to{" "}
        <code className="rounded bg-fg/10 px-1 text-xs text-fg/90">POST /api/sort</code> and skip the free rate limit.
      </p>

      <form onSubmit={create} className="mb-5 flex flex-col gap-2 sm:flex-row">
        <input value={label} onChange={(e) => setLabel(e.target.value)} disabled={!dbConfigured} aria-label="Key label" placeholder="Label, e.g. Zapier" className={`${inputCls} disabled:opacity-50`} />
        <button disabled={!dbConfigured || busy} className={`${primaryBtn} shrink-0`}>
          {busy ? <Spinner /> : <Icon name="plus" />}
          Generate key
        </button>
      </form>

      {newKey && (
        <div className="mb-5 animate-fade-up rounded-xl border border-emerald-400/40 bg-emerald-400/10 p-3">
          <p className="mb-2 text-sm text-emerald-200 light:text-emerald-800">Copy this key now. You won’t be able to see it again.</p>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <code className="min-w-0 flex-1 break-all rounded-lg bg-fg/10 p-2 text-xs text-fg">{newKey}</code>
            <button type="button" onClick={copy} className={`${quietBtn} border border-fg/15`}>
              <Icon name={copied ? "check" : "copy"} />
              {copied ? "Copied" : "Copy key"}
            </button>
          </div>
        </div>
      )}

      {keys.length === 0 ? (
        <p className="rounded-xl border border-dashed border-fg/15 px-4 py-10 text-center text-sm text-fg/70">
          {dbConfigured ? "No API keys yet." : "API keys need Supabase, which isn’t connected."}
        </p>
      ) : (
        <ul className="space-y-2">
          {keys.map((k, i) => (
            <li key={k.id} className="flex min-h-14 animate-fade-up items-center gap-3 rounded-xl border border-fg/10 bg-fg/[0.02] px-3 py-2" style={{ animationDelay: `${Math.min(i, 12) * 20}ms` }}>
              <div className="min-w-0 flex-1">
                <p className={`truncate text-sm font-medium ${k.active ? "text-fg/90" : "text-fg/60 line-through"}`}>{k.label}</p>
                <p className="text-xs text-fg/60">
                  <code>{k.preview}</code> · created {new Date(k.created_at).toLocaleDateString()} ·{" "}
                  {k.last_used ? `last used ${new Date(k.last_used).toLocaleDateString()}` : "never used"}
                </p>
              </div>
              {k.active ? (
                <ConfirmButton label="Revoke" confirmLabel="Tap again to revoke" onConfirm={() => revoke(k)} />
              ) : (
                <span className="rounded bg-red-500/15 px-1.5 py-0.5 text-xs text-red-300 light:text-red-700">Revoked</span>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
