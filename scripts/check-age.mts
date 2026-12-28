// Self-check for domain dates: `npm run check:age`. Never contacts a registry.
import assert from "node:assert/strict";
import { describe, groupOf, groupsFor, type DatedDomain, type View } from "../src/lib/age.ts";
import { lookupDomains, mainDomain, readRecord } from "../src/lib/rdap.ts";

// Registries list the main domain only.
const main = (d: string) => Object.values(mainDomain(d)).join(" ");
assert.equal(main("mail.google.com"), "google.com own");
assert.equal(main("shop.acme.co.uk"), "acme.co.uk own");
assert.equal(main("someone.github.io"), "someone.github.io hosted");
assert.equal(main("github.io"), "github.io own");
assert.equal(main("report.pdf"), "report.pdf fake");

// Answers as the registries really give them.
const event = (eventAction: string, eventDate: string) => ({ eventAction, eventDate });
assert.deepEqual(
  readRecord({
    events: [event("transfer", "2012-03-09T18:03:32Z"), event("expiration", "2028-01-13T00:12:14Z"), event("registration", "2001-01-13T00:12:14Z")],
    entities: [{ roles: ["registrar"], vcardArray: ["vcard", [["fn", {}, "text", "MarkMonitor Inc."]]] }] as never,
  }),
  { status: "ok", registrar: "MarkMonitor Inc.", created: "2001-01-13", expires: "2028-01-13" },
);
assert.deepEqual(readRecord({ events: [event("last changed", "2026-09-25T00:00:00Z")] }), { status: "ok", registrar: null, created: null, expires: null }); // .au
assert.equal(readRecord({ events: [event("registration", "0001-01-01T00:00:00Z")] }).created, null);
assert.equal(readRecord({ events: [event("registration", "soon")] }).created, null);

// Every domain lands in one group, including on the days where groups meet.
const today = "2026-12-28";
const row = (created: string | null, expires: string | null = null, status: DatedDomain["status"] = "ok"): DatedDomain => ({ domain: "a.com", registrar: "", registrarRaw: null, status, created, expires });
const label = (r: DatedDomain, v: View) => groupsFor(v).find((g) => g.id === groupOf(r, v, today))!.label + " | " + describe(r, v, today);
assert.equal(label(row("2026-12-28"), "age"), "Under 3 months old | 0 days old");
assert.equal(label(row("2026-12-29"), "age"), "Under 3 months old | 0 days old"); // registered "tomorrow" in another time zone
assert.equal(label(row("2026-09-30"), "age"), "Under 3 months old | 2 months old");
assert.equal(label(row("2026-09-29"), "age"), "3 to 12 months old | 2 months old");
assert.equal(label(row("2025-12-29"), "age"), "3 to 12 months old | 11 months old");
assert.equal(label(row("2025-12-28"), "age"), "1 to 3 years old | 12 months old"); // a year ago today
assert.equal(label(row("2024-12-28"), "age"), "1 to 3 years old | 2 years old");
assert.equal(label(row("2023-12-28"), "age"), "3 to 10 years old | 3 years old");
assert.equal(label(row("2016-12-28"), "age"), "Over 10 years old | 10 years old");
assert.equal(label(row("1997-09-15"), "age"), "Over 10 years old | 29 years old");
assert.equal(label(row(null, "2026-12-27"), "expiry"), "Past its expiry date | expired 1 day ago");
assert.equal(label(row(null, "2026-12-28"), "expiry"), "Under 30 days left | expires today");
assert.equal(label(row(null, "2027-01-27"), "expiry"), "Under 30 days left | expires in 30 days");
assert.equal(label(row(null, "2027-01-28"), "expiry"), "1 to 3 months left | expires in 31 days");
assert.equal(label(row(null, "2034-12-13"), "expiry"), "Over a year left | expires in 7 years");
assert.equal(label(row("2001-01-01"), "expiry"), "No public date | Date not published");
assert.equal(label(row(null, null, "unlisted"), "age"), "No public date | Not available for this ending");
assert.equal(label(row(null, null, "hosted"), "age"), "No public date | A name on a shared host");
assert.equal(label(row(null, null, "missing"), "age"), "Not found | Not in the registry");
assert.equal(label(row(null, null, "busy"), "age"), "Not checked yet | Not checked yet");

// Lookups, against pretend registries.
const asked: Record<string, number> = {};
let running = 0, most = 0, ukUp = false;
globalThis.fetch = (async (input: string) => {
  const url = new URL(input);
  if (url.host === "data.iana.org")
    return Response.json({ services: [[["com"], ["https://rdap.verisign.com/com/v1/"]], [["uk"], ["https://rdap.nominet.uk/uk/"]], [["ng"], ["https://rdap.nic.net.ng/"]]] });
  asked[url.host] = (asked[url.host] ?? 0) + 1;
  const name = url.pathname.split("/").pop()!;
  most = Math.max(most, ++running);
  await new Promise((r) => setTimeout(r, 5));
  running--;
  if (url.host === "rdap.nominet.uk" && !ukUp) throw new TypeError("fetch failed");
  if (url.host === "rdap.nic.net.ng") return new Response("<html>", { status: 404, headers: { "content-type": "text/html" } });
  if (name === "nope.com") return new Response(null, { status: 404 });
  return Response.json({ events: [event("registration", "2010-05-05T00:00:00Z")] });
}) as typeof fetch;
const status = async (...d: string[]) => [...(await lookupDomains(d)).values()].map((r) => r.status).join(" ");

assert.equal(await status("acme.com", "mail.acme.com", "nope.com", "x.com.ng", "x.de", "someone.github.io", "report.pdf"), "ok ok missing unlisted unlisted hosted missing");
assert.equal(asked["rdap.verisign.com"], 2); // acme.com once, for both names
assert.equal((await lookupDomains(["mail.acme.com"])).get("mail.acme.com")!.created, "2010-05-05");
assert.equal(asked["rdap.verisign.com"], 2); // and then from memory

most = 0;
await lookupDomains(Array.from({ length: 60 }, (_, i) => `c${i}.com`));
assert.equal(most, 15);

// A registry that refuses is "busy", is left alone, and its neighbours still work.
most = 0;
const uk = Array.from({ length: 40 }, (_, i) => `u${i}.co.uk`);
assert.equal(await status(...uk, "fine.com"), [...uk.map(() => "busy"), "ok"].join(" "));
assert.ok(asked["rdap.nominet.uk"] <= 5, `asked a refusing registry ${asked["rdap.nominet.uk"]} times`);
ukUp = true;
assert.equal(await status("u1.co.uk"), "busy"); // still resting
const realNow = Date.now;
Date.now = () => realNow() + 61_000;
assert.equal(await status("u1.co.uk", "u2.co.uk"), "ok ok"); // refusals were not remembered as answers
console.log("age checks passed");
