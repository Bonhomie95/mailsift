// Self-check for the Phone Sorter rules: `npm run check:phones`.
import assert from "node:assert/strict";
import * as XLSX from "xlsx";
import { readFileToText } from "../src/lib/exportUtils.ts";
import { numbersIn, readNumber, sortPhones } from "../src/lib/phones.ts";

const read = (raw: string, country = "") => {
  const r = readNumber(raw, country);
  return r === "noCode" ? r : "why" in r ? "bad: " + r.why : `${r.number} ${r.country} ${r.getType()}`;
};
const raws = (cell: string) => numbersIn(cell).map((n) => n.why ?? n.raw);

// The same number, however it is written.
for (const w of ["+44 7400 123456", "+44 (0)7400 123456", "(+44) 7400-123456", "+44.7400.123456", "0044 7400 123456", "447400123456"])
  for (const from of ["", "GB", "US"]) assert.equal(read(w, from), "+447400123456 GB MOBILE", `${w} from ${from}`);
for (const w of ["07400 123456", "7400123456", "07400123456"]) assert.equal(read(w, "GB"), "+447400123456 GB MOBILE", w);
for (const w of ["(415) 555-2671", "415.555.2671", "14155552671", "415-555-2671 x12", "+1 415 555 2671"])
  assert.equal(read(w, "US"), "+14155552671 US FIXED_LINE_OR_MOBILE", w);
assert.equal(read("+44 20 7946 0958"), "+442079460958 GB FIXED_LINE");
assert.equal(read("0803 123 4567", "NG"), "+2348031234567 NG MOBILE");
assert.equal(read("+800 1234 5678"), "+80012345678 undefined TOLL_FREE");

// Never guess: a local number with no country, or a short one from elsewhere.
assert.equal(read("07400 123456"), "noCode");
assert.equal(read("4155552671"), "noCode");
assert.equal(read("4722345678", "GB"), "bad: Not a number in the country you chose"); // Oslo, or North Carolina
assert.equal(read("+999 123 456 789"), "bad: No such country code");
assert.equal(read("+44 7400 12"), "bad: Wrong length");
assert.equal(read("+1 055 555 2671"), "bad: No such number");

// Digits that aren't phone numbers are left out, and don't hide the ones that are.
for (const w of ["2026-12-28", "28/12/2026", "2026-12-28 09:15:22", "192.168.100.200", "jo1234567890@acme.com", "https://x.com/12345678901",
  "INV-20261234", "#12345678", "$1234567", "1234567.89", "51.5073509", "-0.1277583", "1735380000000", "AB1234567", "104", "Jane Smith", ""])
  assert.deepEqual(raws(w), [], w);
assert.deepEqual(raws("28/12/2026 0207 946 0958"), ["0207 946 0958"]);
assert.deepEqual(raws("Mobile: 07400 123456 / Tel.020 7946 0958 (home)"), ["07400 123456", "020 7946 0958"]);
assert.deepEqual(raws("+44 7400 123456 +1 415 555 2671"), ["+44 7400 123456", "+1 415 555 2671"]);
assert.deepEqual(raws("4155552671 4155552672 4155552673"), ["4155552671", "4155552672", "4155552673"]);
assert.deepEqual(raws("415-555-2671 ext. 12"), ["415-555-2671 ext. 12"]);
assert.deepEqual(raws("\u202a+44\u00a07400\u2011123456\u202c"), ["+44 7400-123456"]);
assert.deepEqual(raws("٠٧٤٠٠١٢٣٤٥٦"), ["07400123456"]);
assert.deepEqual(raws("4.47911E+11"), ["Rounded by a spreadsheet"]);
assert.deepEqual(raws("4111 1111 1111 1111 1111"), ["Too many digits"]);

// The whole list: each number lands in one place or is counted as a repeat.
const count = (r: Awaited<ReturnType<typeof sortPhones>>) =>
  r.countries.reduce((n, c) => n + c.rows.length, 0) + r.noCode.length + r.invalid.length + r.duplicates;
const list = await sortPhones("+44 7400 123456, 07400 123456; 0044 7400 123456\n+1 415 555 2671 | +14165552671\n+44 20 7946 0958\n12345678", "GB");
assert.deepEqual(list.countries.map((c) => [c.iso, c.rows.map((r) => r.line)]), [["GB", ["mobile", "landline"]], ["US", ["either"]], ["CA", ["either"]]]);
assert.deepEqual([list.duplicates, list.invalid.length, count(list)], [2, 1, 7]);
assert.deepEqual(list.countries[0].rows[0], { plain: "+447400123456", spaced: "+44 7400 123456", local: "07400 123456", line: "mobile", raw: "+44 7400 123456" });
assert.equal((await sortPhones("07400 123456", "")).noCode.length, 1);
assert.equal(count(await sortPhones("", "US")), 0);

// A header picks the phone columns, so an 11-digit ID isn't read as a US number.
const csv = 'Record ID,"Name, full",Mobile Phone\r\n15403217745,"Smith, Jane\nDr",(415) 555-2671\r\n15403217746,T-Mobile,\r\n15403217747,Al,415 555 2672';
const table = await sortPhones(csv, "US");
assert.deepEqual([table.columns, table.countries[0].rows.map((r) => r.plain), count(table)], [["Mobile Phone"], ["+14155552671", "+14155552672"], 2]);
assert.equal(count(await sortPhones("id,phone\n1,415 555 2671,415 555 2672", "US")), 2); // wider than its header: read in full
assert.equal(count(await sortPhones("415 555 2671,Jane\nT-Mobile,Al\n415 555 2672,Bo", "US")), 2); // "T-Mobile" is not a header

// Excel keeps long numbers as numbers. None of their digits may be lost.
const wb = XLSX.utils.book_new();
XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([["Phone", "ID"], [447400123456, 15403217745]]), "A");
XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([["ID", "Phone"], [15403217745, 14155552671]]), "B");
const book = await readFileToText(new File([XLSX.write(wb, { type: "array", bookType: "xlsx" })], "a.xlsx"));
assert.deepEqual((await sortPhones(book, "")).countries.map((c) => c.rows[0].plain), ["+447400123456", "+14155552671"]);

// Awkward input must not hang the rules.
const t = performance.now();
for (const s of ["1 ".repeat(1e5), "(".repeat(1e5), '"'.repeat(1e5), '"a'.repeat(5e4), "1".repeat(1e5), "+1-".repeat(5e4), "a.".repeat(5e4), "1.".repeat(5e4)]) {
  const t1 = performance.now();
  await sortPhones(s, "US");
  assert.ok(performance.now() - t1 < 1500, `slow on ${s.slice(0, 6)}: ${Math.round(performance.now() - t1)} ms`);
}
console.log("phone checks passed", Math.round(performance.now() - t), "ms on awkward input");
