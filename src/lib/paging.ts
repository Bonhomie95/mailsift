/** Page buttons to show: first, last and the current page ±1, "…" for gaps. */
export function pageNumbers(page: number, pages: number): (number | "…")[] {
  const keep = [...new Set([1, page - 1, page, page + 1, pages])]
    .filter((n) => n >= 1 && n <= pages)
    .sort((a, b) => a - b);
  const out: (number | "…")[] = [];
  let prev = 0;
  for (const n of keep) {
    // A gap of exactly one page is shown as that page, not as "…".
    if (n - prev === 2) out.push(n - 1);
    else if (n - prev > 2) out.push("…");
    out.push(n);
    prev = n;
  }
  return out;
}

/** Nearest valid page, so a list that shrinks never leaves you on an empty one. */
export function clampPage(page: number, total: number, size: number): number {
  return Math.min(Math.max(1, page), Math.max(1, Math.ceil(total / size)));
}

/**
 * One page of drill-down rows (a row per original input). Only the visible page
 * is built: a bucket can hold hundreds of thousands of rows, and rendering them
 * all freezes or crashes the tab.
 */
export function pageRows(
  domains: string[],
  originalsFor: (domain: string) => string[],
  page: number,
  size: number,
) {
  let total = 0;
  for (const d of domains) total += originalsFor(d).length;
  const current = clampPage(page, total, size);
  const start = (current - 1) * size;
  const rows: { domain: string; input: string; idx: number }[] = [];
  let seen = 0;
  for (const domain of domains) {
    if (rows.length >= size) break;
    const originals = originalsFor(domain);
    for (let idx = 0; idx < originals.length; idx++, seen++) {
      if (seen >= start && rows.length < size) rows.push({ domain, input: originals[idx], idx });
    }
  }
  return { rows, total, page: current };
}
