// Self-check for the results stream: `npm run check:stream`.
import assert from "node:assert/strict";
import { ndjson } from "../src/lib/ndjson.ts";

const tick = () => new Promise((r) => setTimeout(r, 1));

/** 1,000 jobs on 5 workers, like the sort routes: how many started, and did the saving step run? */
function job() {
  const seen = { started: 0, saved: false, error: undefined as unknown };
  const res = ndjson(async (emit, gone) => {
    try {
      const worker = async () => {
        while (seen.started < 1000 && !gone()) {
          const n = ++seen.started;
          await tick();
          emit({ n });
        }
      };
      await Promise.all(Array.from({ length: 5 }, worker));
      seen.saved = true;
      emit({ done: true });
    } catch (err) {
      seen.error = err;
      throw err;
    }
  });
  return { res, seen };
}

process.on("unhandledRejection", (err) => assert.fail(err as Error));

// Left to finish: every row, then the closing line.
const full = job();
const lines = (await full.res.text()).trim().split("\n").map((l) => JSON.parse(l));
assert.equal(lines.length, 1001);
assert.deepEqual(lines.at(-1), { done: true });

// Visitor leaves after the first row: no error, work stops, what was found is still saved.
const cut = job();
const reader = cut.res.body!.getReader();
await reader.read();
await reader.cancel();
const atCut = cut.seen.started;
while (!cut.seen.saved && !cut.seen.error) await tick();
await tick();
assert.equal(cut.seen.error, undefined);
assert.ok(cut.seen.started <= atCut + 5, `kept working: ${atCut} -> ${cut.seen.started}`);

console.log("stream checks passed");
