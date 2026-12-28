"use client";

import { useEffect, useState } from "react";
import Spinner from "@/components/Spinner";

export interface ApiResult {
  ok: boolean;
  status: number;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  data: any;
}

/** fetch + JSON that never throws, so every caller can show a real message. */
export async function api(url: string, method = "GET", body?: unknown): Promise<ApiResult> {
  try {
    const res = await fetch(url, {
      method,
      headers: body === undefined ? undefined : { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    if (data.error === "Unauthorized.") data.error = "Your login has expired. Reload the page and log in again.";
    return { ok: res.ok, status: res.status, data };
  } catch {
    return { ok: false, status: 0, data: { error: "Can’t reach the server. Check your connection and try again." } };
  }
}

/** Report the outcome of an action. */
export type Notify = (text: string, kind?: "ok" | "error") => void;

// 16px text on phones: iOS zooms the page in when a smaller field is focused.
export const inputCls =
  "w-full min-h-11 rounded-lg border border-fg/15 bg-ink-900 px-3 py-2 text-base text-fg outline-none transition placeholder:text-fg/40 focus:border-brand-400 focus:ring-2 focus:ring-brand-400/30 sm:min-h-10 sm:text-sm";
export const primaryBtn =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-brand-500 px-4 text-sm font-semibold text-white transition duration-150 hover:bg-brand-600 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40 disabled:active:scale-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-400 sm:min-h-10";
export const quietBtn =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-lg px-4 text-sm text-fg/70 transition duration-150 hover:bg-fg/10 hover:text-fg active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-400 sm:min-h-10";
export const cardCls = "rounded-2xl border border-fg/10 bg-ink-800/60 p-4 backdrop-blur sm:p-5";

const ICONS = {
  search: "M21 21l-4.3-4.3M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14z",
  x: "M6 6l12 12M18 6L6 18",
  plus: "M12 5v14M5 12h14",
  down: "M6 9l6 6 6-6",
  out: "M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9",
  grid: "M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z",
  copy: "M9 9h11v11H9zM5 15H4V4h11v1",
  check: "M5 12l5 5L20 7",
  info: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 11v5M12 8h.01",
} as const;

export function Icon({ name, className = "h-4 w-4" }: { name: keyof typeof ICONS; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={`shrink-0 ${className}`} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={ICONS[name]} />
    </svg>
  );
}

/** Destructive button: the first tap asks, the second (within 4s) does it. */
export function ConfirmButton({
  label,
  confirmLabel,
  onConfirm,
}: {
  label: string;
  confirmLabel: string;
  onConfirm: () => Promise<void>;
}) {
  const [armed, setArmed] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!armed) return;
    const t = setTimeout(() => setArmed(false), 4000);
    return () => clearTimeout(t);
  }, [armed]);

  return (
    <button
      type="button"
      disabled={busy}
      onClick={async () => {
        if (!armed) return setArmed(true);
        setArmed(false);
        setBusy(true);
        await onConfirm();
        setBusy(false);
      }}
      className={`inline-flex min-h-11 items-center gap-2 rounded-lg px-4 text-sm font-medium transition duration-150 active:scale-[0.98] disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-red-400 sm:min-h-10 ${
        armed
          ? "bg-red-600 text-white hover:bg-red-700"
          : "text-red-300 hover:bg-red-500/10 light:text-red-700"
      }`}
    >
      {busy && <Spinner className="h-3.5 w-3.5" />}
      <span aria-live="polite">{armed ? confirmLabel : label}</span>
    </button>
  );
}
