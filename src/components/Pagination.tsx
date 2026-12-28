"use client";

import { pageNumbers } from "@/lib/paging";

/** Pager with a row count. Renders nothing when everything fits on one page. */
export default function Pagination({
  page,
  size,
  total,
  onPage,
  label,
}: {
  page: number;
  size: number;
  total: number;
  onPage: (page: number) => void;
  /** What is being paged, for screen readers, e.g. "Providers". */
  label: string;
}) {
  const pages = Math.ceil(total / size);
  if (pages <= 1) return null;
  const from = (page - 1) * size + 1;
  const to = Math.min(total, page * size);
  const btn =
    "inline-flex h-11 min-w-11 items-center justify-center rounded-lg px-2 text-sm tabular-nums transition duration-150 active:scale-95 disabled:pointer-events-none disabled:opacity-30 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-400 sm:h-9 sm:min-w-9";
  const idle = "text-fg/70 hover:bg-fg/10 hover:text-fg";

  return (
    <nav aria-label={`${label} pages`} className="flex flex-col items-center gap-2 sm:flex-row sm:justify-between">
      <p className="text-xs tabular-nums text-fg/60" aria-live="polite">
        {from.toLocaleString()}–{to.toLocaleString()} of {total.toLocaleString()}
      </p>
      <div className="flex w-full items-center justify-between gap-1 sm:w-auto">
        <button type="button" onClick={() => onPage(page - 1)} disabled={page === 1} className={`${btn} ${idle}`} aria-label="Previous page">
          <Chevron d="M15 5l-7 7 7 7" />
          <span className="ml-1 sm:hidden">Prev</span>
        </button>
        <span className="text-sm tabular-nums text-fg/70 sm:hidden">
          Page {page.toLocaleString()} of {pages.toLocaleString()}
        </span>
        <span className="hidden items-center gap-1 sm:flex">
          {pageNumbers(page, pages).map((n, i) =>
            n === "…" ? (
              <span key={`gap-${i}`} className="px-1 text-fg/40" aria-hidden>
                …
              </span>
            ) : (
              <button
                key={n}
                type="button"
                onClick={() => onPage(n)}
                aria-label={`Page ${n}`}
                aria-current={n === page ? "page" : undefined}
                className={`${btn} ${n === page ? "bg-brand-500 font-semibold text-white" : idle}`}
              >
                {n.toLocaleString()}
              </button>
            ),
          )}
        </span>
        <button type="button" onClick={() => onPage(page + 1)} disabled={page === pages} className={`${btn} ${idle}`} aria-label="Next page">
          <span className="mr-1 sm:hidden">Next</span>
          <Chevron d="M9 5l7 7-7 7" />
        </button>
      </div>
    </nav>
  );
}

function Chevron({ d }: { d: string }) {
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={d} />
    </svg>
  );
}
