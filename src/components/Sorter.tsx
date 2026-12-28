"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { parseText } from "@/lib/parse";
import { useSingleTab } from "@/lib/useSingleTab";
import { useSessionQuota, FREE_SESSION_LIMIT } from "@/lib/useSessionQuota";
import {
  readFileToText,
  formatCountdown,
  tableToCsv,
  downloadCsv,
  downloadBlob,
  fileSlug,
  fileStamp,
} from "@/lib/exportUtils";
import { pageRows } from "@/lib/paging";
import Pagination from "./Pagination";
import Spinner from "./Spinner";

interface Result {
  domain: string;
  providerId: string;
  provider: string;
  category: string;
  color: string;
  matchedBy: "domain" | "mx" | "ns" | "none";
  matchedPattern?: string;
  evidence?: string;
  confidence?: "high" | "medium" | "none";
  hasSpf?: boolean;
  hasDmarc?: boolean;
  mx: string[];
  ns: string[];
}

interface HistoryEntry {
  id: string;
  ts: number;
  count: number;
  top: string;
  topColor: string;
  results: Result[];
  text: string;
}

const RESUME_KEY = "mailsift-last-sort";
const RESUME_MAX_AGE_MS = 1000 * 60 * 60 * 24; // 24h

interface RegInfo {
  registrarId: string;
  registrar: string;
  registrarRaw: string | null;
  color: string;
  /** "busy": the registry didn't answer, so ask again next time. */
  status?: string;
}

interface Bucket {
  id: string;
  label: string;
  color: string;
  domains: string[];
}

type Dimension = "provider" | "registrar";

const CHUNK = 1000; // domains per streaming request (keeps each under the timeout)
const REG_CHUNK = 100;
const HISTORY_KEY = "mailsift-history";
const HISTORY_MAX = 8;
const DRILL_PAGE = 50; // drill-down rows per page

// Columns the user can include when exporting a full table (CSV/XLSX).
const EXPORT_COLUMNS: { key: string; label: string }[] = [
  { key: "input", label: "Email / input" },
  { key: "domain", label: "Domain" },
  { key: "provider", label: "Mail provider" },
  { key: "confidence", label: "Confidence" },
  { key: "matched_by", label: "Matched by" },
  { key: "matched_pattern", label: "Matched pattern" },
  { key: "spf", label: "SPF" },
  { key: "dmarc", label: "DMARC" },
  { key: "mx", label: "MX records" },
  { key: "ns", label: "NS records" },
  { key: "registrar", label: "Registrar" },
];
const DEFAULT_EXPORT_COLS = [
  "input",
  "domain",
  "provider",
  "mx",
  "ns",
  "registrar",
];

export default function Sorter() {
  const { blocked } = useSingleTab();
  const quota = useSessionQuota("mail");

  const [text, setText] = useState("");
  const [fileName, setFileName] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<{
    done: number;
    total: number;
  } | null>(null);
  const [results, setResults] = useState<Result[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [activeBucket, setActiveBucket] = useState<string | null>(null);
  // Page within the open bucket. Tied to the bucket, so opening another starts at 1.
  const [drillPos, setDrillPos] = useState<{ bucket: string | null; page: number }>({ bucket: null, page: 1 });
  const [dragOver, setDragOver] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const [dimension, setDimension] = useState<Dimension>("provider");
  const [regByDomain, setRegByDomain] = useState<Record<string, RegInfo>>({});
  const [regBusy, setRegBusy] = useState(false);
  const [regProgress, setRegProgress] = useState<{
    done: number;
    total: number;
  } | null>(null);
  const [restoredNote, setRestoredNote] = useState<string | null>(null);
  const [bucketFilter, setBucketFilter] = useState("");
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [deliverability, setDeliverability] = useState(false);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [showHistory, setShowHistory] = useState(false);
  const [exportCols, setExportCols] = useState<string[]>(DEFAULT_EXPORT_COLS);
  const [showExportCols, setShowExportCols] = useState(false);
  const [selectedBuckets, setSelectedBuckets] = useState<Set<string>>(
    new Set(),
  );
  const [zipping, setZipping] = useState(false);
  const [dlFormat, setDlFormat] = useState<"csv" | "txt" | "xlsx">("csv");
  const [sortSummary, setSortSummary] = useState<{
    count: number;
    ms: number;
  } | null>(null);
  const drilldownRef = useRef<HTMLDivElement>(null);
  const [suggestOpen, setSuggestOpen] = useState(false);
  const [suggestValue, setSuggestValue] = useState("");
  const [suggestNote, setSuggestNote] = useState("");
  const [suggestMsg, setSuggestMsg] = useState<string | null>(null);
  const [suggestSending, setSuggestSending] = useState(false);

  async function submitSuggestion() {
    if (!suggestValue.trim()) return;
    setSuggestSending(true);
    setSuggestMsg(null);
    try {
      const res = await fetch("/api/suggest", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ value: suggestValue, note: suggestNote }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) setSuggestMsg(j.error || "Couldn't submit — try again.");
      else {
        setSuggestMsg("Thanks! We'll review it and add it soon.");
        setSuggestValue("");
        setSuggestNote("");
      }
    } catch {
      setSuggestMsg("Couldn't submit — try again.");
    } finally {
      setSuggestSending(false);
    }
  }

  // Restore the previous sort on load so a refresh doesn't lose a big run.
  useEffect(() => {
    try {
      const raw = localStorage.getItem(RESUME_KEY);
      if (!raw) return;
      const saved = JSON.parse(raw) as {
        text: string;
        results: Result[];
        regByDomain: Record<string, RegInfo>;
        dimension: Dimension;
        ts: number;
      };
      if (!saved.results?.length || Date.now() - saved.ts > RESUME_MAX_AGE_MS)
        return;
      setText(saved.text || "");
      setResults(saved.results);
      setRegByDomain(saved.regByDomain || {});
      setDimension(saved.dimension || "provider");
      setRestoredNote(
        `Restored your last sort of ${saved.results.length.toLocaleString()} domains from ${new Date(
          saved.ts,
        ).toLocaleString()}.`,
      );
    } catch {
      /* ignore corrupt/oversized state */
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Registrars are looked up only while their view is open, and only once a sort
  // has finished: during one, the domain list isn't complete yet.
  useEffect(() => {
    if (dimension === "registrar" && !busy && results.length) {
      fetchRegistrars(results.map((r) => r.domain));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dimension, busy]);

  // Load recent-sorts history once.
  useEffect(() => {
    try {
      const raw = localStorage.getItem(HISTORY_KEY);
      if (raw) setHistory(JSON.parse(raw));
    } catch {
      /* ignore */
    }
  }, []);

  function pushHistory(res: Result[], srcText: string) {
    if (!res.length) return;
    const counts = new Map<string, { n: number; color: string }>();
    for (const r of res) {
      const c = counts.get(r.provider) ?? { n: 0, color: r.color };
      c.n++;
      counts.set(r.provider, c);
    }
    const top = [...counts.entries()].sort((a, b) => b[1].n - a[1].n)[0];
    const entry: HistoryEntry = {
      id: Math.random().toString(36).slice(2),
      ts: Date.now(),
      count: res.length,
      top: top?.[0] ?? "—",
      topColor: top?.[1].color ?? "#6d5efc",
      results: res,
      text: srcText,
    };
    setHistory((prev) => {
      const next = [entry, ...prev].slice(0, HISTORY_MAX);
      // Trim oldest entries until it fits in localStorage.
      for (let keep = next.length; keep >= 1; keep--) {
        try {
          localStorage.setItem(
            HISTORY_KEY,
            JSON.stringify(next.slice(0, keep)),
          );
          return next.slice(0, keep);
        } catch {
          /* too big — try fewer */
        }
      }
      return next;
    });
  }

  function restoreHistory(entry: HistoryEntry) {
    setText(entry.text);
    setResults(entry.results);
    setRegByDomain({});
    setDimension("provider");
    setActiveBucket(null);
    setShowHistory(false);
    setRestoredNote(
      `Loaded a sort of ${entry.count.toLocaleString()} domains from ${new Date(entry.ts).toLocaleString()}.`,
    );
  }

  function persistSort(
    res: Result[],
    reg: Record<string, RegInfo>,
    dim: Dimension,
    srcText: string,
  ) {
    try {
      localStorage.setItem(
        RESUME_KEY,
        JSON.stringify({
          text: srcText,
          results: res,
          regByDomain: reg,
          dimension: dim,
          ts: Date.now(),
        }),
      );
    } catch {
      // Likely over the storage quota on a very large sort — skip silently.
    }
  }

  const parsed = useMemo(() => parseText(text), [text]);
  const resultByDomain = useMemo(() => {
    const m: Record<string, Result> = {};
    for (const r of results) m[r.domain] = r;
    return m;
  }, [results]);

  const buckets = useMemo<Bucket[]>(() => {
    const map = new Map<string, Bucket>();
    for (const r of results) {
      let id: string, label: string, color: string;
      if (dimension === "provider") {
        id = r.providerId;
        label = r.provider;
        color = r.color;
      } else {
        const reg = regByDomain[r.domain];
        if (!reg) continue; // registrar not loaded yet
        id = reg.registrarId;
        label = reg.registrar;
        color = reg.color;
      }
      let b = map.get(id);
      if (!b) {
        b = { id, label, color, domains: [] };
        map.set(id, b);
      }
      b.domains.push(r.domain);
    }
    return [...map.values()].sort(
      (a, b) => b.domains.length - a.domains.length,
    );
  }, [results, dimension, regByDomain]);

  const sortedCount = useMemo(
    () => buckets.reduce((n, b) => n + b.domains.length, 0),
    [buckets],
  );

  // Filter the bucket list by label (handy when there are dozens of providers).
  const visibleBuckets = useMemo(() => {
    const q = bucketFilter.trim().toLowerCase();
    if (!q) return buckets;
    return buckets.filter((b) => b.label.toLowerCase().includes(q));
  }, [buckets, bucketFilter]);

  // Analytics for the Insights panel.
  const insights = useMemo(() => {
    if (!results.length) return null;
    let mx = 0,
      ns = 0,
      none = 0,
      noMail = 0,
      notChecked = 0,
      spf = 0,
      dmarc = 0,
      delivChecked = 0;
    for (const r of results) {
      if (r.matchedBy === "mx" || r.matchedBy === "domain") mx++;
      else if (r.matchedBy === "ns") ns++;
      else none++;
      if (r.providerId === "__no_mail__") noMail++;
      if (r.providerId === "__not_checked__") notChecked++;
      if (r.hasSpf !== undefined && r.hasDmarc !== undefined) {
        delivChecked++;
        if (r.hasSpf) spf++;
        if (r.hasDmarc) dmarc++;
      }
    }
    const top = buckets[0];
    const bigThree = results.filter((r) =>
      ["google-workspace", "microsoft-365"].includes(r.providerId),
    ).length;
    const inputTokens = parsed.total;
    return {
      inputTokens,
      unique: results.length,
      dedupPct: inputTokens
        ? Math.round((1 - results.length / inputTokens) * 100)
        : 0,
      providerCount: buckets.length,
      top,
      topPct:
        top && sortedCount
          ? Math.round((top.domains.length / sortedCount) * 100)
          : 0,
      mx,
      ns,
      matchedPct: results.length
        ? Math.round(((mx + ns) / results.length) * 100)
        : 0,
      none,
      noMail,
      notChecked,
      bigThreePct: results.length
        ? Math.round((bigThree / results.length) * 100)
        : 0,
      delivChecked,
      spfPct: delivChecked ? Math.round((spf / delivChecked) * 100) : 0,
      dmarcPct: delivChecked ? Math.round((dmarc / delivChecked) * 100) : 0,
    };
  }, [results, buckets, sortedCount, parsed.total]);

  async function handleFile(file: File) {
    setError(null);
    setFileName(file.name);
    try {
      const content = await readFileToText(file);
      setText((prev) => (prev ? prev + "\n" + content : content));
    } catch {
      setError("Could not read that file. Try CSV, TXT, or XLSX.");
    }
  }

  async function fetchRegistrars(domains: string[]) {
    const missing = domains.filter((d) => !regByDomain[d] || regByDomain[d].status === "busy");
    if (missing.length === 0) return;
    setRegBusy(true);
    setRegProgress({ done: 0, total: missing.length });
    const acc: Record<string, RegInfo> = {};
    try {
      for (let i = 0; i < missing.length; i += REG_CHUNK) {
        const slice = missing.slice(i, i + REG_CHUNK);
        const res = await fetch("/api/registrar", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ domains: slice }),
        });
        if (!res.ok) throw new Error("Registrar lookup failed.");
        const j = (await res.json()) as {
          results: (RegInfo & { domain: string })[];
        };
        for (const row of j.results)
          acc[row.domain] = {
            registrarId: row.registrarId,
            registrar: row.registrar,
            registrarRaw: row.registrarRaw,
            color: row.color,
            status: row.status,
          };
        setRegByDomain((prev) => ({ ...prev, ...acc }));
        setRegProgress({
          done: Math.min(i + REG_CHUNK, missing.length),
          total: missing.length,
        });
      }
      // Update the saved session so registrar data survives a refresh too.
      persistSort(results, { ...regByDomain, ...acc }, "registrar", text);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Registrar lookup failed.");
    } finally {
      setRegBusy(false);
      setRegProgress(null);
    }
  }

  function switchDimension(next: Dimension) {
    setDimension(next);
    setActiveBucket(null);
    setSelectedBuckets(new Set());
  }

  async function runSort() {
    setError(null);
    if (blocked) {
      setError(
        "MailSift is already open in another tab. Close it to sort here.",
      );
      return;
    }
    const domains = parsed.domains;
    if (domains.length === 0) {
      setError(
        "No valid domains or emails found. Paste a list or upload a file.",
      );
      return;
    }
    if (domains.length > quota.remaining) {
      setError(
        `That's ${domains.length.toLocaleString()} domains but you only have ${quota.remaining.toLocaleString()} left this session (free limit ${FREE_SESSION_LIMIT.toLocaleString()}).`,
      );
      return;
    }

    setBusy(true);
    setResults([]);
    setRegByDomain({});
    setActiveBucket(null);
    setSelectedBuckets(new Set());
    setSortSummary(null);
    setProgress({ done: 0, total: domains.length });
    const startedAt = performance.now();

    const collected: Result[] = [];
    // Repaint at most ~every 70ms so results appear one-by-one as they stream
    // in, without thrashing React on huge lists.
    let lastFlush = 0;
    const flush = (force = false) => {
      const now = performance.now();
      if (force || now - lastFlush >= 70) {
        setResults([...collected]);
        lastFlush = now;
      }
    };

    try {
      for (let i = 0; i < domains.length; i += CHUNK) {
        const slice = domains.slice(i, i + CHUNK);
        const res = await fetch("/api/sort", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ domains: slice, deliverability }),
        });
        if (!res.ok || !res.body) {
          const j = await res.json().catch(() => ({}));
          throw new Error(j.error || `Server error (${res.status}).`);
        }

        // Read NDJSON: one result per line, painted as it streams in.
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          let nl: number;
          while ((nl = buffer.indexOf("\n")) >= 0) {
            const line = buffer.slice(0, nl).trim();
            buffer = buffer.slice(nl + 1);
            if (!line) continue;
            let obj: Result & { done?: boolean };
            try {
              obj = JSON.parse(line);
            } catch {
              continue;
            }
            if (obj.done) continue; // summary marker
            collected.push(obj);
            setProgress({ done: collected.length, total: domains.length });
            flush();
          }
        }
        flush(true); // ensure this chunk is fully painted
      }
      quota.add(domains.length);
      setRestoredNote(null);
      setSortSummary({
        count: collected.length,
        ms: performance.now() - startedAt,
      });
      persistSort(collected, regByDomain, dimension, text);
      pushHistory(collected, text);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong.");
    } finally {
      setBusy(false);
      setProgress(null);
    }
  }

  // Value for one export column, for a given result + original input line.
  function cellValue(key: string, r: Result, input: string): string {
    const reg = regByDomain[r.domain];
    switch (key) {
      case "input":
        return input;
      case "domain":
        return r.domain;
      case "provider":
        return r.provider;
      case "confidence":
        return r.confidence ?? "";
      case "matched_by":
        return r.matchedBy;
      case "matched_pattern":
        return r.matchedPattern ?? "";
      case "spf":
        return r.hasSpf === undefined ? "" : r.hasSpf ? "yes" : "no";
      case "dmarc":
        return r.hasDmarc === undefined ? "" : r.hasDmarc ? "yes" : "no";
      case "mx":
        return r.mx.join(" | ");
      case "ns":
        return r.ns.join(" | ");
      case "registrar":
        return reg?.registrar ?? "";
      default:
        return "";
    }
  }

  // Build a table (header + rows) from the currently-selected columns.
  function buildTable(source: Result[]): string[][] {
    const selected = exportCols.length ? exportCols : ["input"];
    const cols = EXPORT_COLUMNS.filter((c) => selected.includes(c.key)).map(
      (c) => c.key,
    );
    const rows: string[][] = [cols];
    for (const r of source) {
      for (const input of originalsFor(r.domain)) {
        rows.push(cols.map((c) => cellValue(c, r, input)));
      }
    }
    return rows;
  }

  function exportAll() {
    downloadCsv("mailsift-all.csv", buildTable(results));
  }

  // Expand a domain back to the exact emails/domains the user entered for it
  // (never truncated). Falls back to the domain if it was entered bare.
  function originalsFor(domain: string): string[] {
    const o = parsed.originals[domain];
    return o && o.length ? o : [domain];
  }

  function exportBucket(b: Bucket) {
    const source = b.domains.map((d) => resultByDomain[d]).filter(Boolean);
    downloadCsv(
      `mailsift-${b.id.replace(/[^a-z0-9]+/gi, "-")}.csv`,
      buildTable(source),
    );
  }

  // Build one file for a bucket in the chosen download format.
  //  txt  → just the emails, one per line
  //  csv  → table using the columns picked above
  //  xlsx → single-sheet workbook of the same table
  async function bucketFile(
    b: Bucket,
  ): Promise<{ content: string | Uint8Array; ext: string }> {
    const source = b.domains.map((d) => resultByDomain[d]).filter(Boolean);
    if (dlFormat === "txt") {
      return {
        content: source.flatMap((r) => originalsFor(r.domain)).join("\n"),
        ext: "txt",
      };
    }
    if (dlFormat === "xlsx") {
      const XLSX = await import("xlsx");
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(
        wb,
        XLSX.utils.aoa_to_sheet(buildTable(source)),
        "Results",
      );
      const out = XLSX.write(wb, {
        type: "array",
        bookType: "xlsx",
      }) as ArrayBuffer;
      return { content: new Uint8Array(out), ext: "xlsx" };
    }
    return { content: tableToCsv(buildTable(source)), ext: "csv" };
  }

  const bucketFilename = (b: Bucket, ext: string) =>
    `mailsift_${fileSlug(b.label)}_${fileStamp()}.${ext}`;

  // Download one bucket, or zip several. Used by the per-row icon and
  // "download selected".
  async function downloadBuckets(list: Bucket[]) {
    if (list.length === 0) return;
    setZipping(true);
    try {
      if (list.length === 1) {
        const { content, ext } = await bucketFile(list[0]);
        const blob =
          typeof content === "string"
            ? new Blob([content], {
                type:
                  ext === "csv"
                    ? "text/csv;charset=utf-8"
                    : "text/plain;charset=utf-8",
              })
            : new Blob([content as BlobPart], {
                type: "application/octet-stream",
              });
        downloadBlob(bucketFilename(list[0], ext), blob);
        return;
      }
      const { createZip } = await import("@/lib/zip");
      // De-dupe filenames inside the archive.
      const seen = new Map<string, number>();
      const files = [];
      for (const b of list) {
        const { content, ext } = await bucketFile(b);
        let name = `${fileSlug(b.label)}.${ext}`;
        const n = seen.get(name) ?? 0;
        seen.set(name, n + 1);
        if (n) name = `${fileSlug(b.label)}-${n}.${ext}`;
        files.push({ name, content });
      }
      downloadBlob(
        `mailsift_${dimension}s_${fileStamp()}.zip`,
        createZip(files),
      );
    } finally {
      setZipping(false);
    }
  }

  // Bring the drill-down table into view when a bucket is opened.
  useEffect(() => {
    if (!activeBucket) return;
    const t = setTimeout(
      () =>
        drilldownRef.current?.scrollIntoView({
          behavior: "smooth",
          block: "nearest",
        }),
      60,
    );
    return () => clearTimeout(t);
  }, [activeBucket]);

  // Quick-jump chips for the buckets people look for first.
  const jumpTargets = useMemo(
    () =>
      buckets.filter((b) =>
        ["__other_mail__", "__self_hosted__", "__no_mail__", "__not_checked__"].includes(b.id),
      ),
    [buckets],
  );

  // Pre-fill the suggestion box from an unclassified bucket: use its most
  // common MX host, with a couple of example domains as context.
  function suggestFixFor(b: Bucket) {
    const hosts = new Map<string, number>();
    for (const d of b.domains) {
      for (const h of resultByDomain[d]?.mx ?? [])
        hosts.set(h, (hosts.get(h) ?? 0) + 1);
    }
    const topHost =
      [...hosts.entries()].sort((a, b2) => b2[1] - a[1])[0]?.[0] ?? "";
    setSuggestValue(topHost);
    setSuggestNote(
      `Seen on ${b.domains.length} domain(s), e.g. ${b.domains.slice(0, 3).join(", ")}. Currently bucketed as "${b.label}".`,
    );
    setSuggestMsg(null);
    setSuggestOpen(true);
    setTimeout(
      () =>
        document
          .getElementById("suggest-box")
          ?.scrollIntoView({ behavior: "smooth", block: "center" }),
      60,
    );
  }

  function toggleBucketSelect(id: string) {
    setSelectedBuckets((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  }
  function toggleSelectAll() {
    const ids = visibleBuckets.map((b) => b.id);
    const allSelected =
      ids.length > 0 && ids.every((id) => selectedBuckets.has(id));
    setSelectedBuckets(allSelected ? new Set() : new Set(ids));
  }

  // Clear saved results, history and the restored session — but NOT the quota
  // window (mailsift-quota-*), so a user can't wipe cache to reset their limit.
  function clearCache() {
    localStorage.removeItem(RESUME_KEY);
    localStorage.removeItem(HISTORY_KEY);
    setResults([]);
    setRegByDomain({});
    setText("");
    setFileName(null);
    setHistory([]);
    setActiveBucket(null);
    setRestoredNote(null);
    setError(null);
    setSortSummary(null);
  }

  function downloadText(filename: string, content: string) {
    const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  }

  // Download exactly what the user submitted (their raw input, untouched).
  function downloadInput() {
    downloadText("mailsift-input.txt", text);
  }

  // Emails-only exports (just the addresses, one per line — no other columns).
  function exportEmailsAll() {
    downloadText(
      "mailsift-emails.txt",
      results.flatMap((r) => originalsFor(r.domain)).join("\n"),
    );
  }
  function exportBucketEmails(b: Bucket) {
    downloadText(
      `mailsift-${b.id.replace(/[^a-z0-9]+/gi, "-")}-emails.txt`,
      b.domains.flatMap((d) => originalsFor(d)).join("\n"),
    );
  }

  // Professional export: an .xlsx workbook with a Summary sheet + all results.
  async function exportXlsx() {
    const XLSX = await import("xlsx");
    const wb = XLSX.utils.book_new();

    const summary = [[dimLabel, "Count", "Share %"]];
    for (const b of buckets)
      summary.push([
        b.label,
        String(b.domains.length),
        String(
          sortedCount ? Math.round((b.domains.length / sortedCount) * 100) : 0,
        ),
      ]);
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.aoa_to_sheet(summary),
      "Summary",
    );

    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.aoa_to_sheet(buildTable(results)),
      "Results",
    );
    XLSX.writeFile(wb, "mailsift-report.xlsx");
  }

  async function copyBucketDomains(b: Bucket) {
    // Copy the full emails/domains the user entered — not truncated to domains.
    const lines = b.domains.flatMap((d) => originalsFor(d));
    try {
      await navigator.clipboard.writeText(lines.join("\n"));
      setCopiedId(b.id);
      setTimeout(() => setCopiedId((c) => (c === b.id ? null : c)), 1500);
    } catch {
      /* clipboard blocked — ignore */
    }
  }

  const shown = activeBucket
    ? buckets.find((b) => b.id === activeBucket)
    : null;
  const dimLabel = dimension === "provider" ? "Providers" : "Registrars";

  // Only the visible page of the drill-down is built (see pageRows).
  const drillPage = drillPos.bucket === activeBucket ? drillPos.page : 1;
  const drill = useMemo(() => {
    if (!shown) return null;
    return pageRows(shown.domains, originalsFor, drillPage, DRILL_PAGE);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shown, parsed.originals, drillPage]);

  // Live quota: while sorting, count down as domains resolve (committed at the end).
  const liveDone = busy && progress ? progress.done : 0;
  const liveUsed = Math.min(quota.limit, quota.used + liveDone);
  const liveRemaining = Math.max(0, quota.remaining - liveDone);

  // Would this list blow past the remaining 3-hour allowance? (checked up-front)
  const exceedsQuota = !busy && parsed.domains.length > quota.remaining;

  const selectedVisibleCount = visibleBuckets.filter((b) =>
    selectedBuckets.has(b.id),
  ).length;
  const allVisibleSelected =
    visibleBuckets.length > 0 && selectedVisibleCount === visibleBuckets.length;

  return (
    <div className="space-y-6">
      {blocked && (
        <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm text-amber-200 light:text-amber-800">
          ⚠️&ensp;MailSift is already open in another tab. On the free plan you can
          only sort in one tab at a time. Close the other tab, then reload here.
        </div>
      )}

      {restoredNote && (
        <div className="flex items-center justify-between rounded-xl border border-brand-400/30 bg-brand-500/10 py-1 pl-4 pr-2 text-sm text-brand-400 light:text-brand-600">
          <span>↩ {restoredNote}</span>
          <button
            onClick={() => {
              localStorage.removeItem(RESUME_KEY);
              setResults([]);
              setRegByDomain({});
              setText("");
              setRestoredNote(null);
            }}
            className="link-btn text-fg/50 hover:text-fg/80"
          >
            Clear
          </button>
        </div>
      )}

      {history.length > 0 && (
        <div className="rounded-xl border border-fg/10 bg-ink-800/40 px-4 py-1">
          <div className="flex items-center gap-2">
            <button
              onClick={() => setShowHistory((s) => !s)}
              className="link-btn -ml-2 font-medium text-fg/60 hover:text-fg/90"
            >
              🕘&ensp;Recent sorts ({history.length}) {showHistory ? "▾" : "▸"}
            </button>
            {showHistory && (
              <button
                onClick={() => {
                  localStorage.removeItem(HISTORY_KEY);
                  setHistory([]);
                }}
                className="link-btn -mr-2 ml-auto text-fg/40 hover:text-fg/70"
              >
                Clear history
              </button>
            )}
          </div>
          {showHistory && (
            <div className="flex flex-wrap gap-2 pb-2.5 pt-1">
              {history.map((h) => (
                <button
                  key={h.id}
                  onClick={() => restoreHistory(h)}
                  className="flex min-h-11 items-center gap-2 rounded-lg border border-fg/10 bg-fg/[0.03] px-3 text-xs sm:min-h-9 text-fg/80 hover:bg-fg/[0.07]"
                  title={new Date(h.ts).toLocaleString()}
                >
                  <span
                    className="h-2 w-2 rounded-full"
                    style={{ backgroundColor: h.topColor }}
                  />
                  {h.count.toLocaleString()} domains · top {h.top}
                  <span className="text-fg/30">
                    {new Date(h.ts).toLocaleDateString()}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1.1fr_0.9fr]">
        {/* Input */}
        <div className="rounded-2xl border border-fg/10 bg-ink-800/60 p-4 backdrop-blur sm:p-5">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-fg/60">
              Your list
            </h2>
            <span className="text-xs text-fg/40">
              {parsed.domains.length.toLocaleString()} unique · {parsed.invalid}{" "}
              skipped
            </span>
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
            className={`relative rounded-xl border-2 border-dashed transition ${
              dragOver ? "border-brand-400 bg-brand-500/10" : "border-fg/10"
            }`}
          >
            <textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                // Cmd/Ctrl+Enter to sort without reaching for the mouse.
                if (
                  (e.metaKey || e.ctrlKey) &&
                  e.key === "Enter" &&
                  !busy &&
                  !exceedsQuota
                ) {
                  e.preventDefault();
                  runSort();
                }
              }}
              placeholder={
                "Paste domains or emails here...\n\nsales@hinet.net, acme.com; example.org\nfoo.io  bar.net"
              }
              className="h-56 w-full resize-none rounded-xl bg-transparent p-4 text-sm text-fg/90 outline-none placeholder:text-fg/25"
            />
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-3">
            <button
              onClick={() => fileRef.current?.click()}
              className="min-h-11 rounded-lg border border-fg/15 bg-fg/5 px-4 text-sm text-fg/80 transition hover:bg-fg/10 active:scale-[0.98] sm:min-h-10"
            >
              📎&ensp;Upload file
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
            {text && (
              <button
                onClick={downloadInput}
                className="min-h-11 rounded-lg border border-fg/15 bg-fg/5 px-4 text-sm text-fg/80 transition hover:bg-fg/10 active:scale-[0.98] sm:min-h-10"
              >
                ⬇ Download input
              </button>
            )}
            {fileName && (
              <span className="text-xs text-fg/40">Loaded: {fileName}</span>
            )}
            <span className="ml-auto text-xs text-fg/40">
              CSV · TXT · XLSX · commas, semicolons, spaces, new lines
            </span>
          </div>

          <label className="mt-3 flex cursor-pointer items-center gap-2 text-xs text-fg/60">
            <input
              type="checkbox"
              checked={deliverability}
              onChange={(e) => setDeliverability(e.target.checked)}
              className="h-3.5 w-3.5 accent-brand-500"
            />
            Also check <strong className="text-fg/80">SPF &amp; DMARC</strong>{" "}
            deliverability (a little slower)
          </label>

          {exceedsQuota && (
            <div className="mt-4 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-2.5 text-sm text-amber-200 light:text-amber-800">
              ⚠️&ensp;That&rsquo;s {parsed.domains.length.toLocaleString()} domains,
              but you only have{" "}
              <strong>{quota.remaining.toLocaleString()}</strong> left in this
              3-hour window
              {quota.resetAt && (
                <> (resets in {formatCountdown(quota.resetAt)})</>
              )}
              . Remove some, or wait for the window to reset.
            </div>
          )}

          <div className="mt-4 flex gap-3">
            <button
              onClick={runSort}
              disabled={
                busy || blocked || parsed.domains.length === 0 || exceedsQuota
              }
              className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-brand-500 to-indigo-500 px-4 py-3 font-semibold text-white shadow-lg shadow-brand-500/20 transition hover:from-brand-400 hover:to-indigo-400 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {busy && <Spinner className="h-4 w-4" />}
              {busy
                ? progress
                  ? `Sorting… ${progress.done.toLocaleString()} / ${progress.total.toLocaleString()} · ${Math.round((progress.done / progress.total) * 100)}%`
                  : "Sorting…"
                : exceedsQuota
                  ? `Too many — ${(parsed.domains.length - quota.remaining).toLocaleString()} over your limit`
                  : `Sort ${parsed.domains.length.toLocaleString()} domain${parsed.domains.length === 1 ? "" : "s"}`}
            </button>
            <button
              onClick={clearCache}
              disabled={
                busy || (results.length === 0 && history.length === 0 && !text)
              }
              className="rounded-xl border border-fg/15 bg-fg/5 px-5 py-3 text-sm font-medium text-fg/70 transition hover:bg-fg/10 disabled:cursor-not-allowed disabled:opacity-40"
              title="Clear your input, saved results and recent-sort history. Your 3-hour usage limit is NOT reset."
            >
              Clear
            </button>
          </div>

          {progress && (
            <div className="mt-3">
              <div className="h-2 overflow-hidden rounded-full bg-fg/10">
                <div
                  className="h-full rounded-full bg-brand-500 transition-all"
                  style={{ width: `${(progress.done / progress.total) * 100}%` }}
                />
              </div>
              <div className="mt-1.5 text-right text-xs text-brand-400 light:text-brand-600">
                {Math.round((progress.done / progress.total) * 100)}% ·{" "}
                {progress.done.toLocaleString()} /{" "}
                {progress.total.toLocaleString()}
              </div>
            </div>
          )}

          {error && (
            <p className="mt-3 text-sm text-red-300 light:text-red-600">
              {error}
            </p>
          )}

          {sortSummary && !busy && !error && (
            <p className="animate-fade-up mt-3 text-sm text-emerald-300 light:text-emerald-700">
              ✓ Sorted {sortSummary.count.toLocaleString()} domain
              {sortSummary.count === 1 ? "" : "s"} in{" "}
              {(sortSummary.ms / 1000).toFixed(1)}s
            </p>
          )}

          <div className="mt-4 flex items-center justify-between text-xs text-fg/40">
            <span className={busy ? "text-brand-400 light:text-brand-600" : ""}>
              {liveUsed.toLocaleString()} / {quota.limit.toLocaleString()} used
              {quota.resetAt && (
                <> · resets in {formatCountdown(quota.resetAt)}</>
              )}
            </span>
            <span className={busy ? "text-brand-400 light:text-brand-600" : ""}>
              {liveRemaining.toLocaleString()} left · 750k / 1h
            </span>
          </div>

          {(results.length > 0 || history.length > 0 || text) && (
            <button
              onClick={clearCache}
              className="link-btn -ml-2 mt-2 text-fg/30 hover:text-fg/60"
              title="Clears your saved results and recent-sort history. Your 3-hour usage limit is NOT reset."
            >
              🧹&ensp;Clear saved history &amp; cache
            </button>
          )}
        </div>

        {/* Results summary */}
        <div className="rounded-2xl border border-fg/10 bg-ink-800/60 p-4 backdrop-blur sm:p-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-x-2">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-fg/60">
              {dimLabel}{" "}
              {sortedCount > 0 && `· ${sortedCount.toLocaleString()}`}
            </h2>
            {results.length > 0 && (
              <div className="-mr-2 flex items-center">
                <span className="mr-1 text-[10px] uppercase text-fg/30">Export</span>
                <button
                  onClick={exportEmailsAll}
                  className="link-btn text-brand-400 light:text-brand-600 hover:text-brand-400/80"
                  title="Just the email addresses, one per line"
                >
                  Emails
                </button>
                <button
                  onClick={exportAll}
                  className="link-btn text-brand-400 light:text-brand-600 hover:text-brand-400/80"
                  title="CSV table with the columns you pick below"
                >
                  CSV
                </button>
                <button
                  onClick={exportXlsx}
                  className="link-btn text-brand-400 light:text-brand-600 hover:text-brand-400/80"
                  title="Excel workbook: Summary + Results (selected columns)"
                >
                  XLSX
                </button>
                <button
                  onClick={() => setShowExportCols((s) => !s)}
                  className={`link-btn ${showExportCols ? "text-fg/80" : "text-fg/40"} hover:text-fg/80`}
                  title="Choose which columns the CSV/XLSX include"
                >
                  Columns ▾
                </button>
              </div>
            )}
          </div>

          {/* Export column picker */}
          {results.length > 0 && showExportCols && (
            <div className="mb-4 rounded-xl border border-fg/10 bg-fg/[0.02] p-3">
              <div className="mb-2 flex flex-wrap items-center justify-between">
                <span className="text-[11px] uppercase text-fg/40">
                  CSV / XLSX columns
                </span>
                <div className="-mx-2 flex">
                  <button
                    onClick={() =>
                      setExportCols(EXPORT_COLUMNS.map((c) => c.key))
                    }
                    className="link-btn text-brand-400 light:text-brand-600 hover:text-brand-400/80"
                  >
                    All
                  </button>
                  <button
                    onClick={() => setExportCols(["input"])}
                    className="link-btn text-brand-400 light:text-brand-600 hover:text-brand-400/80"
                  >
                    Email only
                  </button>
                  <button
                    onClick={() => setExportCols(DEFAULT_EXPORT_COLS)}
                    className="link-btn text-fg/40 hover:text-fg/70"
                  >
                    Reset
                  </button>
                </div>
              </div>
              <div className="flex flex-wrap gap-x-4 gap-y-1.5">
                {EXPORT_COLUMNS.map((c) => (
                  <label
                    key={c.key}
                    className="flex cursor-pointer items-center gap-1.5 text-xs text-fg/70"
                  >
                    <input
                      type="checkbox"
                      checked={exportCols.includes(c.key)}
                      onChange={(e) =>
                        setExportCols((prev) =>
                          e.target.checked
                            ? [...prev, c.key]
                            : prev.filter((k) => k !== c.key),
                        )
                      }
                      className="h-3.5 w-3.5 accent-brand-500"
                    />
                    {c.label}
                  </label>
                ))}
              </div>
            </div>
          )}

          {/* Dimension toggle */}
          <div className="mb-4 inline-flex rounded-lg border border-fg/10 bg-fg/[0.03] p-0.5 text-xs">
            {(["provider", "registrar"] as Dimension[]).map((d) => (
              <button
                key={d}
                onClick={() => switchDimension(d)}
                className={`min-h-10 rounded-md px-4 font-medium transition sm:min-h-8 ${
                  dimension === d
                    ? "bg-brand-500 text-white"
                    : "text-fg/50 hover:text-fg/80"
                }`}
              >
                {d === "provider" ? "Mail provider" : "Registrar"}
              </button>
            ))}
          </div>

          {results.length === 0 ? (
            <div className="flex h-48 flex-col items-center justify-center text-center text-sm text-fg/30">
              <div className="mb-2 text-3xl">🗂️</div>
              Sorted {dimLabel.toLowerCase()} will appear here, each in its own
              bucket.
            </div>
          ) : dimension === "registrar" && (regBusy || busy) && buckets.length === 0 ? (
            <div className="flex h-48 flex-col items-center justify-center text-center text-sm text-fg/40">
              <Spinner className="mb-2 h-6 w-6 text-brand-400 light:text-brand-600" />
              {busy ? "Registrars load when the sort finishes…" : "Looking up registrars via RDAP…"}
              {regProgress && (
                <span className="mt-1 text-xs text-fg/30">
                  {Math.round((regProgress.done / regProgress.total) * 100)}% ·{" "}
                  {regProgress.done.toLocaleString()} /{" "}
                  {regProgress.total.toLocaleString()}
                </span>
              )}
            </div>
          ) : (
            <>
              {dimension === "registrar" && regBusy && regProgress && (
                <div className="mb-3 flex items-center gap-2 text-xs text-fg/40">
                  <Spinner className="h-3.5 w-3.5" />
                  Loading registrars…{" "}
                  {Math.round((regProgress.done / regProgress.total) * 100)}% ·{" "}
                  {regProgress.done.toLocaleString()} /{" "}
                  {regProgress.total.toLocaleString()}
                </div>
              )}
              {!busy && dimension === "provider" && !!insights?.notChecked && (
                <p className="mb-3 rounded-xl border border-amber-400/30 bg-amber-400/10 p-3 text-xs text-fg/80">
                  {insights.notChecked.toLocaleString()} domain{insights.notChecked === 1 ? "" : "s"} gave no answer.
                  Sort again to retry. Any that stay here may have broken DNS.
                </p>
              )}
              {buckets.length > 6 && (
                <input
                  value={bucketFilter}
                  onChange={(e) => setBucketFilter(e.target.value)}
                  placeholder={`Filter ${dimLabel.toLowerCase()}…`}
                  className="mb-3 w-full rounded-lg border border-fg/10 bg-ink-900 px-3 py-1.5 text-xs text-fg/80 outline-none placeholder:text-fg/25 focus:border-brand-400"
                />
              )}
              {/* Quick-jump to the buckets people check first */}
              {jumpTargets.length > 0 && (
                <div className="mb-2 flex flex-wrap items-center gap-1.5 text-[11px]">
                  <span className="text-fg/30">Jump to:</span>
                  {jumpTargets.map((b) => (
                    <button
                      key={b.id}
                      onClick={() => setActiveBucket(b.id)}
                      className="rounded-full border border-fg/10 bg-fg/[0.04] px-3 py-1.5 text-fg/60 hover:border-brand-400/40 hover:text-fg/90"
                    >
                      {b.label} · {b.domains.length.toLocaleString()}
                    </button>
                  ))}
                </div>
              )}

              {/* Select-all + format + bulk download bar */}
              {visibleBuckets.length > 0 && (
                <div className="mb-2 flex flex-wrap items-center gap-2 text-xs text-fg/50">
                  <label
                    className="flex cursor-pointer items-center gap-1.5"
                    title="Select every bucket"
                  >
                    <input
                      type="checkbox"
                      checked={allVisibleSelected}
                      ref={(el) => {
                        if (el)
                          el.indeterminate =
                            selectedVisibleCount > 0 && !allVisibleSelected;
                      }}
                      onChange={toggleSelectAll}
                      className="h-3.5 w-3.5 accent-brand-500"
                    />
                    Select all
                  </label>

                  {/* Download format */}
                  <div
                    className="inline-flex overflow-hidden rounded-lg border border-fg/10"
                    title="Format for bucket downloads"
                  >
                    {(["csv", "txt", "xlsx"] as const).map((f) => (
                      <button
                        key={f}
                        onClick={() => setDlFormat(f)}
                        className={`min-h-11 px-3 text-[11px] uppercase transition sm:min-h-8 ${
                          dlFormat === f
                            ? "bg-brand-500 text-white"
                            : "text-fg/40 hover:text-fg/70"
                        }`}
                      >
                        {f}
                      </button>
                    ))}
                  </div>

                  <button
                    onClick={() =>
                      downloadBuckets(
                        visibleBuckets.filter((b) => selectedBuckets.has(b.id)),
                      )
                    }
                    disabled={selectedVisibleCount === 0 || zipping}
                    className="ml-auto min-h-11 rounded-lg bg-brand-500/90 px-4 font-medium sm:min-h-8 sm:px-3 text-white hover:bg-brand-500 disabled:cursor-not-allowed disabled:bg-fg/10 disabled:text-fg/30"
                  >
                    {zipping
                      ? "Preparing…"
                      : `⬇ Download ${selectedVisibleCount || ""} selected${selectedVisibleCount > 1 ? " (.zip)" : ""}`}
                  </button>
                </div>
              )}

              <div className="scroll-slim max-h-[400px] space-y-2 overflow-y-auto pr-1">
                {visibleBuckets.length === 0 && (
                  <p className="py-4 text-center text-xs text-fg/30">
                    {bucketFilter
                      ? `No ${dimLabel.toLowerCase()} match “${bucketFilter}”.`
                      : "Nothing loaded. Sort again to retry."}
                  </p>
                )}
                {visibleBuckets.map((b) => {
                  const pct = sortedCount
                    ? Math.round((b.domains.length / sortedCount) * 100)
                    : 0;
                  const isSel = selectedBuckets.has(b.id);
                  return (
                    <div
                      key={b.id}
                      className={`rounded-xl border px-3 py-2.5 transition ${
                        activeBucket === b.id
                          ? "border-brand-400/60 bg-brand-500/10"
                          : isSel
                            ? "border-brand-400/30 bg-brand-500/[0.06]"
                            : "border-fg/10 bg-fg/[0.03] hover:bg-fg/[0.06]"
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={isSel}
                          onChange={() => toggleBucketSelect(b.id)}
                          className="h-3.5 w-3.5 shrink-0 accent-brand-500"
                          title="Select for multi-download"
                        />
                        <button
                          onClick={() =>
                            setActiveBucket(activeBucket === b.id ? null : b.id)
                          }
                          className="-my-2 flex min-h-11 min-w-0 flex-1 items-center gap-2 text-left"
                        >
                          <span
                            className="h-3 w-3 shrink-0 rounded-full"
                            style={{ backgroundColor: b.color }}
                          />
                          <span className="truncate text-sm font-medium text-fg/90">
                            {b.label}
                          </span>
                          <span className="ml-auto text-sm font-semibold text-fg/90">
                            {b.domains.length.toLocaleString()}
                          </span>
                          <span className="w-8 text-right text-xs text-fg/40">
                            {pct}%
                          </span>
                        </button>
                        <button
                          onClick={() => downloadBuckets([b])}
                          title={`Download ${b.label}`}
                          aria-label={`Download ${b.label}`}
                          className="-my-2 -mr-2 grid h-11 w-9 shrink-0 place-items-center rounded-lg text-fg/40 sm:-my-1 sm:h-9 sm:w-9 hover:bg-fg/10 hover:text-brand-400 light:text-brand-600"
                        >
                          ⬇
                        </button>
                      </div>
                      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-fg/10">
                        <div
                          className="h-full rounded-full"
                          style={{ width: `${pct}%`, backgroundColor: b.color }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>
      </div>

      {/* Insights */}
      {insights && (
        <div className="animate-fade-up rounded-2xl border border-fg/10 bg-ink-800/60 p-4 backdrop-blur sm:p-5">
          <h2 className="mb-4 text-sm font-semibold uppercase tracking-wide text-fg/60">
            Insights
          </h2>
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-[auto_1fr]">
            <DistributionDonut
              buckets={buckets}
              total={sortedCount}
              label={dimLabel}
            />
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-3 xl:grid-cols-4">
              <Stat
                label="Unique domains"
                value={insights.unique.toLocaleString()}
                sub={`${insights.dedupPct}% dedup from ${insights.inputTokens.toLocaleString()}`}
              />
              <Stat
                label={dimLabel}
                value={insights.providerCount.toLocaleString()}
                sub="distinct buckets"
              />
              <Stat
                label="Top provider"
                value={insights.top ? `${insights.topPct}%` : "—"}
                sub={insights.top?.label ?? ""}
                accent={insights.top?.color}
              />
              <Stat
                label="Matched"
                value={`${insights.matchedPct}%`}
                sub={`${insights.mx.toLocaleString()} MX · ${insights.ns.toLocaleString()} NS`}
              />
              <Stat
                label="Google + MS"
                value={`${insights.bigThreePct}%`}
                sub="on the big two"
              />
              <Stat
                label="No mail"
                value={insights.noMail.toLocaleString()}
                sub="no MX record"
              />
              {insights.delivChecked > 0 && (
                <>
                  <Stat
                    label="Has SPF"
                    value={`${insights.spfPct}%`}
                    sub={`of ${insights.delivChecked.toLocaleString()} checked`}
                  />
                  <Stat
                    label="Has DMARC"
                    value={`${insights.dmarcPct}%`}
                    sub={`of ${insights.delivChecked.toLocaleString()} checked`}
                  />
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Drill-down for a selected bucket */}
      {shown && (
        <div
          ref={drilldownRef}
          className="animate-fade-up rounded-2xl border border-fg/10 bg-ink-800/60 p-4 backdrop-blur sm:p-5"
        >
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-fg/90">
              <span
                className="h-3 w-3 rounded-full"
                style={{ backgroundColor: shown.color }}
              />
              {shown.label} · {shown.domains.length.toLocaleString()}
            </h3>
            <div className="-mx-2 flex flex-wrap items-center">
              {["__other_mail__", "__self_hosted__"].includes(shown.id) && (
                <button
                  onClick={() => suggestFixFor(shown)}
                  className="link-btn text-amber-300 light:text-amber-700 hover:text-amber-200 light:text-amber-800"
                  title="Tell us which provider these belong to"
                >
                  💡&ensp;Suggest a fix
                </button>
              )}
              <button
                onClick={() => copyBucketDomains(shown)}
                className="link-btn text-brand-400 light:text-brand-600 hover:text-brand-400/80"
              >
                {copiedId === shown.id ? "✓ Copied" : "⧉ Copy emails"}
              </button>
              <button
                onClick={() => exportBucketEmails(shown)}
                className="link-btn text-brand-400 light:text-brand-600 hover:text-brand-400/80"
                title="Just the emails, one per line"
              >
                ⬇ Emails
              </button>
              <button
                onClick={() => exportBucket(shown)}
                className="link-btn text-brand-400 light:text-brand-600 hover:text-brand-400/80"
                title="Full table for this bucket"
              >
                ⬇ CSV
              </button>
            </div>
          </div>
          {/* Scrolls in BOTH axes: the wide table must never push the page sideways. */}
          <div key={drill?.page} className="scroll-slim max-h-72 animate-fade-in overflow-auto rounded-lg border border-fg/5">
            <table className="w-full min-w-[720px] text-left text-sm">
              <thead className="sticky top-0 bg-ink-700/90 text-xs uppercase text-fg/40">
                <tr>
                  <th className="px-3 py-2 font-medium">Email / domain</th>
                  <th className="px-3 py-2 font-medium">Domain</th>
                  <th className="px-3 py-2 font-medium">Mail provider</th>
                  <th className="px-3 py-2 font-medium">Registrar</th>
                  {deliverability && (
                    <th className="px-3 py-2 font-medium">SPF · DMARC</th>
                  )}
                  <th className="px-3 py-2 font-medium">Why it matched</th>
                </tr>
              </thead>
              <tbody>
                {drill?.rows.map(({ domain, input, idx }) => {
                  const r = resultByDomain[domain];
                  const reg = regByDomain[domain];
                  const conf = r?.confidence ?? "none";
                  const confColor =
                    conf === "high"
                      ? "bg-emerald-500/15 text-emerald-300 light:text-emerald-700"
                      : conf === "medium"
                        ? "bg-amber-500/15 text-amber-300 light:text-amber-700"
                        : "bg-fg/10 text-fg/40";
                  // One row per original input — show the full email, never truncated.
                  return (
                    <tr
                      key={domain + ":" + idx}
                      className="border-t border-fg/5"
                    >
                      <td className="px-3 py-2 text-fg/90">{input}</td>
                      <td className="px-3 py-2 text-fg/40">{domain}</td>
                      <td className="px-3 py-2 text-fg/60">
                        {r?.provider ?? "—"}
                      </td>
                      <td className="px-3 py-2 text-fg/60">
                        {reg?.registrar ?? "—"}
                      </td>
                      {deliverability && (
                        <td className="px-3 py-2 text-xs">
                          <span
                            className={
                              r?.hasSpf
                                ? "text-emerald-300 light:text-emerald-700"
                                : "text-fg/30"
                            }
                          >
                            SPF {r?.hasSpf === undefined ? "?" : r.hasSpf ? "✓" : "✗"}
                          </span>
                          <span className="mx-1 text-fg/20">·</span>
                          <span
                            className={
                              r?.hasDmarc
                                ? "text-emerald-300 light:text-emerald-700"
                                : "text-fg/30"
                            }
                          >
                            DMARC {r?.hasDmarc === undefined ? "?" : r.hasDmarc ? "✓" : "✗"}
                          </span>
                        </td>
                      )}
                      <td className="px-3 py-2 text-xs">
                        {r?.matchedPattern ? (
                          <span className="flex flex-wrap items-center gap-1.5">
                            <span
                              className={`rounded px-1.5 py-0.5 uppercase ${confColor}`}
                            >
                              {conf}
                            </span>
                            <span className="text-fg/50">
                              {r.matchedBy} contains
                              <code className="ml-1 rounded bg-fg/10 px-1 text-fg/70">
                                {r.matchedPattern}
                              </code>
                            </span>
                            {r.evidence && (
                              <span className="text-fg/30">({r.evidence})</span>
                            )}
                          </span>
                        ) : (
                          <span className="text-fg/30">
                            {(r?.matchedBy === "ns" ? r?.ns : r?.mx)
                              ?.slice(0, 1)
                              .join(", ") || "no records"}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {drill && (
            <div className="mt-3">
              <Pagination
                label="Results"
                page={drill.page}
                size={DRILL_PAGE}
                total={drill.total}
                onPage={(page) => setDrillPos({ bucket: activeBucket, page })}
              />
            </div>
          )}
        </div>
      )}

      {/* Suggest a missing mail host */}
      <div
        id="suggest-box"
        className="rounded-2xl border border-fg/10 bg-ink-800/40 p-4 backdrop-blur sm:p-5"
      >
        <button
          onClick={() => setSuggestOpen((s) => !s)}
          className="flex w-full items-center justify-between text-left text-sm font-medium text-fg/70 hover:text-fg/90"
        >
          <span>
            💡&ensp;Missing a provider? Suggest a mail host (MX / NS) to add
          </span>
          <span className="text-fg/40">{suggestOpen ? "▾" : "▸"}</span>
        </button>
        {suggestOpen && (
          <div className="mt-4 space-y-3">
            <p className="text-xs text-fg/40">
              Tell us a domain, MX host, or NS host we should recognize (e.g.{" "}
              <code className="rounded bg-fg/10 px-1">acme-mail.com</code> or{" "}
              <code className="rounded bg-fg/10 px-1">mx1.somehost.net</code>).
              We&rsquo;ll review and add it.
            </p>
            <input
              value={suggestValue}
              onChange={(e) => setSuggestValue(e.target.value)}
              placeholder="Domain, MX host, or NS host"
              className="w-full rounded-lg border border-fg/15 bg-ink-900 px-3 py-2 text-sm outline-none focus:border-brand-400"
            />
            <textarea
              value={suggestNote}
              onChange={(e) => setSuggestNote(e.target.value)}
              placeholder="Optional: which provider is it? Any details that help."
              className="h-16 w-full resize-none rounded-lg border border-fg/15 bg-ink-900 px-3 py-2 text-sm outline-none focus:border-brand-400"
            />
            <div className="flex items-center gap-3">
              <button
                onClick={submitSuggestion}
                disabled={suggestSending || !suggestValue.trim()}
                className="min-h-11 rounded-lg bg-brand-500 px-4 text-sm font-semibold sm:min-h-10 text-white hover:bg-brand-400 disabled:opacity-40"
              >
                {suggestSending ? "Sending…" : "Submit suggestion"}
              </button>
              {suggestMsg && (
                <span className="text-xs text-fg/60">{suggestMsg}</span>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function DistributionDonut({
  buckets,
  total,
  label,
}: {
  buckets: Bucket[];
  total: number;
  label: string;
}) {
  const size = 132;
  const stroke = 20;
  const r = (size - stroke) / 2;
  const circ = 2 * Math.PI * r;
  const safeTotal = total || 1;

  // Top 6 buckets; roll the rest into "Other".
  const top = buckets.slice(0, 6);
  const otherCount = buckets.slice(6).reduce((n, b) => n + b.domains.length, 0);
  const segments = [
    ...top.map((b) => ({
      label: b.label,
      value: b.domains.length,
      color: b.color,
    })),
    ...(otherCount
      ? [{ label: "Other", value: otherCount, color: "#5a5a72" }]
      : []),
  ];

  let offset = 0;
  return (
    <div className="flex items-center gap-4">
      <svg
        width={size}
        height={size}
        viewBox={`0 0 ${size} ${size}`}
        role="img"
        aria-label={`${label} distribution`}
      >
        <g transform={`rotate(-90 ${size / 2} ${size / 2})`}>
          <circle
            cx={size / 2}
            cy={size / 2}
            r={r}
            fill="none"
            className="stroke-fg/[0.08]"
            strokeWidth={stroke}
          />
          {segments.map((s, i) => {
            const dash = (s.value / safeTotal) * circ;
            const el = (
              <circle
                key={i}
                cx={size / 2}
                cy={size / 2}
                r={r}
                fill="none"
                stroke={s.color}
                strokeWidth={stroke}
                strokeDasharray={`${dash} ${circ - dash}`}
                strokeDashoffset={-offset}
              />
            );
            offset += dash;
            return el;
          })}
        </g>
        <text
          x="50%"
          y="47%"
          textAnchor="middle"
          className="fill-fg/90"
          style={{ fontSize: 22, fontWeight: 700 }}
        >
          {total.toLocaleString()}
        </text>
        <text
          x="50%"
          y="60%"
          textAnchor="middle"
          className="fill-fg/40"
          style={{ fontSize: 9 }}
        >
          domains
        </text>
      </svg>
      <div className="space-y-1">
        {segments.map((s, i) => (
          <div key={i} className="flex items-center gap-1.5 text-xs text-fg/60">
            <span
              className="h-2.5 w-2.5 shrink-0 rounded-sm"
              style={{ backgroundColor: s.color }}
            />
            <span className="max-w-[140px] truncate">{s.label}</span>
            <span className="ml-auto text-fg/40">
              {Math.round((s.value / safeTotal) * 100)}%
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

function Stat({
  label,
  value,
  sub,
  accent,
}: {
  label: string;
  value: string;
  sub?: string;
  accent?: string;
}) {
  return (
    <div className="rounded-xl border border-fg/10 bg-fg/[0.02] p-3">
      <div className="text-[11px] uppercase tracking-wide text-fg/40">
        {label}
      </div>
      <div className="mt-1 flex items-center gap-1.5 text-xl font-bold text-fg/90">
        {accent && (
          <span
            className="h-2.5 w-2.5 rounded-full"
            style={{ backgroundColor: accent }}
          />
        )}
        {value}
      </div>
      {sub && (
        <div className="mt-0.5 truncate text-[11px] text-fg/40">{sub}</div>
      )}
    </div>
  );
}
