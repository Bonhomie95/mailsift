/**
 * Streams results as newline-delimited JSON (NDJSON): one object per line, sent
 * the moment it's ready. If the visitor leaves partway, `gone()` turns true so
 * `run` can stop starting work, and `emit` does nothing: writing to a stream
 * that has been closed throws.
 */
export function ndjson(
  run: (emit: (row: unknown) => void, gone: () => boolean) => Promise<void>
): Response {
  const encoder = new TextEncoder();
  let gone = false;
  const stream = new ReadableStream({
    async start(controller) {
      await run(
        (row) => {
          if (!gone) controller.enqueue(encoder.encode(JSON.stringify(row) + "\n"));
        },
        () => gone
      );
      if (!gone) controller.close();
    },
    cancel() {
      gone = true;
    },
  });
  return new Response(stream, {
    headers: {
      "content-type": "application/x-ndjson; charset=utf-8",
      "cache-control": "no-store, no-transform",
    },
  });
}
