// Self-check for DNS lookups that fail: `npm run check:dns`. No network: fetch is faked.
import assert from "node:assert/strict";
import { checkDeliverability, lookup, memoryHas, queryA } from "../src/lib/dns.ts";

type Answer = { Status: number; Answer?: { name: string; type: number; data: string }[] } | "down" | 429;
const rows = (type: number, ...data: string[]): Answer => ({ Status: 0, Answer: data.map((d) => ({ name: "", type, data: d })) });
const NONE: Answer = { Status: 0 };
const NO_SUCH_DOMAIN: Answer = { Status: 3 };
const SERVER_FAILURE: Answer = { Status: 2 };

let reply: (type: string, service: "cloudflare" | "google") => Answer;
globalThis.fetch = (async (url: string) => {
  const u = new URL(url);
  const a = reply(u.searchParams.get("type")!, u.host === "dns.google" ? "google" : "cloudflare");
  if (a === "down") throw new TypeError("fetch failed");
  return a === 429 ? new Response("", { status: 429 }) : Response.json(a);
}) as typeof fetch;

// Every way to fail: not an answer, and not remembered.
for (const bad of ["down", 429, SERVER_FAILURE] as Answer[]) {
  reply = () => bad;
  assert.deepEqual(await lookup("a.com"), { mx: [], ns: [], failed: true });
  assert.equal(memoryHas("a.com"), false);
  assert.deepEqual(await checkDeliverability("a.com"), { spf: undefined, dmarc: undefined });
  assert.deepEqual(await queryA("a.com"), []);
}

// Only the mail half fails: the NS half must not make it look checked.
reply = (type) => (type === "MX" ? "down" : rows(2, "dion.ns.cloudflare.com."));
assert.deepEqual(await lookup("a.com"), { mx: [], ns: ["dion.ns.cloudflare.com"], failed: true });
assert.equal(memoryHas("a.com"), false);

// The second service covers for the first, and the next sort gets it right.
reply = (type, service) =>
  service === "cloudflare" ? SERVER_FAILURE : type === "MX" ? rows(15, "10 SMTP.Google.com.") : rows(2, "ns1.a.com.");
assert.deepEqual(await lookup("a.com"), { mx: ["smtp.google.com"], ns: ["ns1.a.com"] });
assert.equal(memoryHas("a.com"), true);

// Really no mail: a real answer, remembered. "0 ." is how a domain says it takes none.
for (const [domain, none] of [["b.com", NONE], ["c.com", NO_SUCH_DOMAIN], ["d.com", rows(15, "0 .")]] as [string, Answer][]) {
  reply = () => none;
  assert.deepEqual((await lookup(domain)).mx, []);
  assert.equal((await lookup(domain)).failed, undefined);
  assert.equal(memoryHas(domain), true);
}

reply = (type) => (type === "A" ? rows(1, "1.2.3.4") : rows(16, '"v=spf1 -all"'));
assert.deepEqual(await checkDeliverability("e.com"), { spf: true, dmarc: false });
assert.deepEqual(await queryA("e.com"), ["1.2.3.4"]);
console.log("dns checks passed");
