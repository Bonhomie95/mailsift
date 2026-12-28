// Self-check for provider matching: `npm run check:match` (Node 23.6+ runs TS directly).
import assert from "node:assert/strict";
import { matchDomain } from "../src/lib/match.ts";
import { SEED_PROVIDERS } from "../src/lib/providers-seed.ts";

const CF = ["dion.ns.cloudflare.com"];
const id = (mx: string[], ns: string[], domain: string) =>
  matchDomain({ mx, ns }, SEED_PROVIDERS, domain).providerId;

// An unrecognized MX must never be labelled by its DNS host.
assert.equal(id(["mx.some-unknown-host.example"], CF, "acme.com"), "__other_mail__");
assert.equal(id(["mail.acme.com"], CF, "acme.com"), "__self_hosted__");
assert.equal(id(["mx1-hosting.jellyfish.systems"], CF, "acme.com"), "namecheap-hosting");
// Real Cloudflare Email Routing, and the no-MX fallback, still work.
assert.equal(id(["route1.mx.cloudflare.net"], CF, "acme.com"), "cloudflare-email");
assert.equal(id([], CF, "acme.com"), "cloudflare-email");
assert.equal(id([], [], "acme.com"), "__no_mail__");
// A failed lookup is not "no mail", and the DNS host must not stand in for it.
const failed = (mx: string[], ns: string[], domain: string) =>
  matchDomain({ mx, ns, failed: true }, SEED_PROVIDERS, domain).providerId;
assert.equal(failed([], [], "acme.com"), "__not_checked__");
assert.equal(failed([], CF, "acme.com"), "__not_checked__");
assert.equal(failed(["smtp.google.com"], [], "acme.com"), "google-workspace");
assert.equal(failed([], [], "foxmail.com"), id([], [], "foxmail.com")); // known by name alone
assert.equal(id(["smtp.google.com"], CF, "acme.com"), "google-workspace");
console.log("match checks passed");
