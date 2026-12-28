// Self-check for the List Cleaner rules: `npm run check:clean`.
import assert from "node:assert/strict";
import { checkEmail, cleanList, fixDomain } from "../src/lib/clean.ts";

const personal = new Set(["gmail.com", "mail.com", "email.com", "ymail.com"]);
const kind = (w: string) => {
  const r = checkEmail(w, personal);
  return r && (r.fix ? `${r.group} ${r.fix}` : r.group);
};
const all = (want: string | null, list: string) => list.split(" ").forEach((w) => assert.equal(kind(w), want, w));

// Typos, and only typos. A wrong "correction" would mail a stranger.
all("typo jo@gmail.com", "jo@gmial.com jo@gmal.com jo@gmaill.com jo@gmail.con jo@gmial.con jo@gmail.co jo@gmail.cm jo@gmail jo@gmailcom jo@gnail.com");
all("typo jo@yahoo.co.uk", "jo@yaho.co.uk jo@yahooo.co.uk");
all("typo jo@acme.com", "jo@acme.con jo@acme.cmo");
for (const real of `gmail.com mail.com ymail.com email.com gail.com grail.com hmail.com cloud.com icould.com iloud.com protomail.com
  hotmaik.com homail.es homail.it hootmail.it hotmai.de hotmaiil.co.uk hotmial.fr ouutlook.es
  outlook.fr yahoo.co yahoo.co.jp hotmail.se acme.co acme.cm acme.om acme.cam live.com me.com aol.com constructor.toString`.split(/\s+/))
  assert.equal(fixDomain(real), null, real);

all("business", "jo@acme.com jo@acme.co jo@mail.acme.co.uk jo@münchen.de o'neil@acme.com salesman@acme.com informatics@acme.com");
all("team", "info@acme.com Sales@acme.com no-reply@acme.com customer.service@acme.com info2@acme.com sales+uk@acme.com info@gmail.com");
all("personal", "jo@gmail.com jo.b+x@gmail.com jo@yahoo.fr jo@hotmail.co.uk jo@live.com.au jo@gmx.de");
all("throwaway", "jo@mailinator.com jo@team.mailinator.com info@yopmail.com");
all("broken", "jo@ @acme.com jo@acme jo@@acme.com jo@a@b.com jo..b@acme.com .jo@acme.com jo@acme..com jo@-acme.com jo@acme.c0m logo@2x.png jo(x)@acme.com");
all(null, "acme.com Jane @jane https://medium.com/@jane medium.com/@jane @ @@");

// Clean-up of what surrounds an address. A password stuck to it is dropped.
for (const w of ['"jo@acme.com"', "<jo@acme.com>", "Jo<jo@acme.com>", "mailto:jo@acme.com?subject=hi", "%20jo@acme.com", "(jo@acme.com).", "JO@ACME.COM", "jo@acme.com:pa55@word"])
  assert.deepEqual(checkEmail(w, personal), { group: "business", email: "jo@acme.com" }, w);

// Every address lands in one group or is counted as a duplicate, whatever its
// case. Corrected typos don't repeat an address that is already there.
const list = "name,email\nJo,jo@acme.com\nJo,JO@ACME.com\nAl,al@gmial.com\nAl,al@gmail.com;al@gmal.com | bo@gmial.com\ninfo@acme.com x@yopmail.com jo@acme";
const { groups, duplicates } = await cleanList(list);
assert.deepEqual(groups.typo, [{ email: "bo@gmial.com", fix: "bo@gmail.com" }]);
assert.equal(duplicates, 3);
assert.equal(Object.values(groups).flat().length + duplicates, list.match(/@/g)!.length);
const out = Object.values(groups).flat().map((r) => r.fix ?? r.email);
assert.equal(new Set(out).size, out.length);
assert.deepEqual((await cleanList("")).duplicates, 0);

// A very long word must not hang the rules.
const t = performance.now();
for (const w of ["a".repeat(2e5) + "@" + "b".repeat(2e5), "a.".repeat(1e5) + "@b.com", "a@" + "b-".repeat(1e5) + ".com", "<".repeat(5e4) + "@"]) checkEmail(w, personal);
assert.ok(performance.now() - t < 1000, "slow on long words");
console.log("clean checks passed");
