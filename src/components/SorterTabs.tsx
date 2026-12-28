"use client";

import { useEffect, useState } from "react";
import Sorter from "./Sorter";
import CountrySorter from "./CountrySorter";
import AgeSorter from "./AgeSorter";
import ListCleaner from "./ListCleaner";
import PhoneSorter from "./PhoneSorter";
import Spinner from "./Spinner";

type Tab = "mail" | "country" | "age" | "phone" | "clean";

// `short` is for phones and tablets, where six full names don't fit on one line.
const TABS: { id: Tab; label: string; short: string; icon: string; blurb: string }[] = [
  { id: "mail", label: "Mail Sorter", short: "Mail", icon: "📬", blurb: "Sort by mail provider & registrar" },
  { id: "country", label: "Country Sorter", short: "Country", icon: "🌍", blurb: "Sort by country, timezone & best send time" },
  { id: "age", label: "Domain Age Sorter", short: "Age", icon: "🎂", blurb: "Sort by registration or expiry date" },
  { id: "phone", label: "Phone Sorter", short: "Phone", icon: "📱", blurb: "Sort by country, mobile or landline" },
  { id: "clean", label: "List Cleaner", short: "Cleaner", icon: "🧹", blurb: "Remove duplicates, typos & bad addresses" },
];

const TAB =
  "flex items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-1 py-3 text-sm font-medium sm:gap-2 sm:px-3 sm:py-2 lg:px-4";

export default function SorterTabs() {
  const [tab, setTab] = useState<Tab>("mail");
  // Until the client has mounted, the tools can't be interacted with, so we show
  // a loading spinner. On the server (and the first client paint) this renders,
  // then swaps to the live tool once React hydrates — giving users a visible
  // "loading" cue during the JS download/parse.
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  const active = TABS.find((t) => t.id === tab)!;

  return (
    <div className="space-y-5">
      <div className="flex flex-col items-stretch gap-2 sm:items-start xl:flex-row xl:items-center xl:justify-between">
        {/* Two rows of three on phones. `contents` lets the link share the tabs' grid. */}
        <div className="grid grid-cols-3 rounded-xl border border-fg/10 bg-fg/[0.03] p-1 sm:inline-flex">
          <div role="tablist" aria-label="Sorter mode" className="contents sm:flex">
            {TABS.map((t) => (
              <button
                key={t.id}
                role="tab"
                aria-selected={tab === t.id}
                disabled={!mounted}
                onClick={() => setTab(t.id)}
                className={`${TAB} transition disabled:opacity-60 ${
                  tab === t.id
                    ? "bg-gradient-to-r from-brand-500 to-indigo-500 text-white shadow-lg shadow-brand-500/20"
                    : "text-fg/50 hover:text-fg/80"
                }`}
              >
                <span aria-hidden>{t.icon}</span>
                <span className="lg:hidden">{t.short}</span>
                <span className="max-lg:hidden">{t.label}</span>
              </button>
            ))}
          </div>
          {/* Must stay a plain <a>, not next/link: people paste passwords there,
              and only a full page load drops the ad scripts running here. */}
          <a
            href="/login-sorter"
            className={`${TAB} text-fg/50 transition hover:text-fg/80`}
          >
            <span aria-hidden>🔐</span>
            <span className="lg:hidden">Login</span>
            <span className="max-lg:hidden">Login Sorter</span>
          </a>
        </div>
        <p className="text-xs text-fg/40">{active.blurb}</p>
      </div>

      {!mounted ? (
        <div className="flex h-64 flex-col items-center justify-center gap-3 rounded-2xl border border-fg/10 bg-ink-800/60 text-fg/40 backdrop-blur">
          <Spinner className="h-7 w-7 text-brand-400 light:text-brand-600" />
          <span className="text-sm">Loading {active.label}…</span>
        </div>
      ) : tab === "mail" ? (
        <Sorter />
      ) : tab === "country" ? (
        <CountrySorter />
      ) : null}
      {/* These stay mounted: unlike the other two they save nothing, so switching
          tabs would lose the list and stop a running lookup. */}
      {mounted && (
        <>
          <div hidden={tab !== "age"}>
            <AgeSorter />
          </div>
          <div hidden={tab !== "phone"}>
            <PhoneSorter />
          </div>
          <div hidden={tab !== "clean"}>
            <ListCleaner />
          </div>
        </>
      )}
    </div>
  );
}
