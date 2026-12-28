// Self-check for paging: `npm run check:paging`.
import assert from "node:assert/strict";
import { clampPage, pageNumbers, pageRows } from "../src/lib/paging.ts";

assert.deepEqual(pageNumbers(1, 1), [1]);
assert.deepEqual(pageNumbers(1, 28), [1, 2, "…", 28]);
assert.deepEqual(pageNumbers(3, 28), [1, 2, 3, 4, "…", 28]);
assert.deepEqual(pageNumbers(4, 28), [1, 2, 3, 4, 5, "…", 28]);
assert.deepEqual(pageNumbers(14, 28), [1, "…", 13, 14, 15, "…", 28]);
assert.deepEqual(pageNumbers(28, 28), [1, "…", 27, 28]);

assert.equal(clampPage(9, 0, 10), 1);
assert.equal(clampPage(9, 25, 10), 3);
assert.equal(clampPage(0, 25, 10), 1);

// Walking every page yields every row once, in order, even when one domain's
// inputs straddle a page break.
const originals: Record<string, string[]> = { a: ["1", "2", "3"], b: ["4"], c: ["5", "6", "7", "8"] };
const get = (d: string) => originals[d];
const all = [1, 2, 3].flatMap((p) => pageRows(["a", "b", "c"], get, p, 3).rows.map((r) => r.input));
assert.deepEqual(all, ["1", "2", "3", "4", "5", "6", "7", "8"]);
assert.equal(pageRows(["a", "b", "c"], get, 99, 3).page, 3);
assert.deepEqual(pageRows([], get, 1, 3), { rows: [], total: 0, page: 1 });
console.log("paging checks passed");
