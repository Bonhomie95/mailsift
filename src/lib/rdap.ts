/**
 * RDAP domain lookups (the modern, JSON replacement for WHOIS): registrar,
 * registration date and expiry date, all from one request.
 *
 * Each domain goes to its TLD's own registry, found through the IANA bootstrap
 * list (data.iana.org/rdap/dns.json).
 *
 * Registries limit how fast they answer, and .uk blocks us for a while after a
 * burst. So lookups are capped per registry, and a registry that keeps refusing
 * is left alone for a minute. What it didn't answer is reported as "busy",
 * never as "has no date", and is not cached.
 */

import { parse } from "tldts";

export type LookupStatus =
  /** The registry answered. Either date can still be missing: some don't publish them. */
  | "ok"
  /** The registry doesn't list it. */
  | "missing"
  /** This ending has no public lookup. */
  | "unlisted"
  /** A name under a shared host, such as someone.github.io. */
  | "hosted"
  /** No answer this time. */
  | "busy";

export interface DomainRecord {
  status: LookupStatus;
  registrar: string | null;
  /** YYYY-MM-DD */
  created: string | null;
  expires: string | null;
}

const only = (status: LookupStatus): DomainRecord => ({ status, registrar: null, created: null, expires: null });

const CACHE = new Map<string, DomainRecord & { until: number }>();
const DAY_MS = 1000 * 60 * 60 * 24;
const CACHE_MAX = 750_000;

// --- Which registry to ask ---

/** Registries that answer but aren't in the IANA list. Checked 2026-12-28. */
const EXTRA_REGISTRIES: Record<string, string> = {
  io: "https://rdap.identitydigital.services/rdap/",
  me: "https://rdap.identitydigital.services/rdap/",
  co: "https://rdap.registry.co/co/",
  us: "https://rdap.nic.us/",
};

let bootstrapPromise: Promise<Map<string, string> | null> | null = null;

async function loadBootstrap(): Promise<Map<string, string> | null> {
  try {
    const res = await fetch("https://data.iana.org/rdap/dns.json", {
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) throw new Error(`IANA ${res.status}`);
    const json = (await res.json()) as { services: [string[], string[]][] };
    const map = new Map(Object.entries(EXTRA_REGISTRIES));
    for (const [tlds, urls] of json.services) {
      const base = urls.find((u) => u.startsWith("https")) ?? urls[0];
      if (!base) continue;
      for (const tld of tlds) map.set(tld.toLowerCase(), base.replace(/\/?$/, "/"));
    }
    return map;
  } catch {
    bootstrapPromise = null; // try again on the next lookup
    return null;
  }
}

/** Registries list company.com, not mail.company.com. */
export function mainDomain(domain: string): { domain: string; kind: "own" | "hosted" | "fake" } {
  const p = parse(domain, { allowPrivateDomains: true });
  if (p.isPrivate) return p.domain ? { domain: p.domain, kind: "hosted" } : { domain, kind: "own" };
  return { domain: p.domain ?? domain, kind: p.isIcann ? "own" : "fake" };
}

// --- RDAP response parsing ---
interface RdapVcardProp {
  0: string;
  1: Record<string, unknown>;
  2: string;
  3: string;
}
interface RdapEntity {
  roles?: string[];
  vcardArray?: [string, RdapVcardProp[]];
  entities?: RdapEntity[];
}
export interface RdapResponse {
  entities?: RdapEntity[];
  events?: { eventAction?: string; eventDate?: string }[];
}

function extractFn(entity: RdapEntity): string | null {
  const props = entity.vcardArray?.[1];
  if (!props) return null;
  for (const p of props) {
    if (p[0] === "fn" && typeof p[3] === "string" && p[3].trim()) return p[3].trim();
  }
  return null;
}

function findRegistrar(entities: RdapEntity[] | undefined): string | null {
  if (!entities) return null;
  for (const e of entities) {
    if (e.roles?.includes("registrar")) {
      const fn = extractFn(e);
      if (fn) return fn;
    }
    const nested = findRegistrar(e.entities);
    if (nested) return nested;
  }
  return null;
}

function eventDay(json: RdapResponse, action: string): string | null {
  const t = Date.parse(json.events?.find((e) => e.eventAction === action)?.eventDate ?? "");
  // The first domain dates from 1985; anything older is a placeholder.
  return t >= Date.UTC(1985, 0) ? new Date(t).toISOString().slice(0, 10) : null;
}

export function readRecord(json: RdapResponse): DomainRecord {
  return {
    status: "ok",
    registrar: findRegistrar(json.entities),
    created: eventDay(json, "registration"),
    expires: eventDay(json, "expiration"),
  };
}

// --- Going easy on each registry ---

interface Registry {
  free: number;
  waiting: (() => void)[];
  /** Refusals in a row. */
  refusals: number;
  restUntil: number;
}
const REGISTRIES = new Map<string, Registry>();
const REST_MS = 60_000;

function registryAt(base: string): Registry {
  const host = new URL(base).host;
  let r = REGISTRIES.get(host);
  if (!r) {
    // .com, .net and .org answered 15 at a time without a refusal. Others are unproven.
    r = { free: /\.(verisign\.com|publicinterestregistry\.org)$/.test(host) ? 15 : 3, waiting: [], refusals: 0, restUntil: 0 };
    REGISTRIES.set(host, r);
  }
  return r;
}

async function ask(base: string, domain: string, deadline: number): Promise<DomainRecord> {
  const registry = registryAt(base);
  if (registry.free > 0) registry.free--;
  else await new Promise<void>((go) => registry.waiting.push(go));
  try {
    for (let attempt = 0; attempt < 2; attempt++) {
      if (Date.now() > deadline || Date.now() < registry.restUntil) break;
      try {
        const res = await fetch(`${base}domain/${encodeURIComponent(domain)}`, {
          headers: { accept: "application/rdap+json" },
          signal: AbortSignal.timeout(8000),
        });
        if (res.ok) {
          const record = readRecord((await res.json()) as RdapResponse);
          registry.refusals = 0;
          return record;
        }
        await res.body?.cancel();
        if (res.status === 404) {
          registry.refusals = 0;
          // A web page instead of an RDAP answer means the lookup itself isn't there (.ng).
          return only(res.headers.get("content-type")?.includes("html") ? "unlisted" : "missing");
        }
      } catch {
        // Dropped, timed out or unreadable: counts as a refusal.
      }
      if (++registry.refusals >= 3) {
        registry.refusals = 0;
        registry.restUntil = Date.now() + REST_MS;
      }
    }
    return only("busy");
  } finally {
    const next = registry.waiting.shift();
    if (next) next();
    else registry.free++;
  }
}

// --- Lookups ---

async function lookup(domain: string, deadline: number): Promise<DomainRecord> {
  const hit = CACHE.get(domain);
  if (hit && hit.until > Date.now()) return hit;

  const bootstrap = await (bootstrapPromise ??= loadBootstrap());
  if (!bootstrap) return only("busy");
  const base = bootstrap.get(domain.slice(domain.lastIndexOf(".") + 1));
  const record = base ? await ask(base, domain, deadline) : only("unlisted");

  if (record.status !== "busy") {
    if (CACHE.size >= CACHE_MAX) {
      let drop = CACHE_MAX / 10;
      for (const k of CACHE.keys()) {
        CACHE.delete(k);
        if (--drop <= 0) break;
      }
    }
    // One that isn't registered yet could be tomorrow.
    CACHE.set(domain, { ...record, until: Date.now() + (record.status === "missing" ? DAY_MS : 7 * DAY_MS) });
  }
  return record;
}

/** Looks up every domain. Whatever isn't answered within `budgetMs` comes back as "busy". */
export async function lookupDomains(domains: string[], budgetMs = 45_000): Promise<Map<string, DomainRecord>> {
  const deadline = Date.now() + budgetMs;
  const byMain = new Map<string, Promise<DomainRecord>>();
  const results = await Promise.all(
    domains.map(async (asked): Promise<[string, DomainRecord]> => {
      const { domain, kind } = mainDomain(asked);
      if (kind !== "own") return [asked, only(kind === "hosted" ? "hosted" : "missing")];
      let found = byMain.get(domain);
      if (!found) byMain.set(domain, (found = lookup(domain, deadline)));
      return [asked, await found];
    }),
  );
  return new Map(results);
}
