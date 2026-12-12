// The chat's streamed reply (2026-12-11): while Claude works, an event for each lookup it makes, so the page can say
// what it's doing (wait.ts); then the answer. Server-sent events over the POST's own response, a type proxies pass on
// as it comes instead of holding back to compress. The local subscription bridge sends the Worker its lookups the
// same way.

export const STREAM_TYPE = 'text/event-stream';

const encoder = new TextEncoder();
export const eventBytes = (data: unknown) => encoder.encode(`data: ${JSON.stringify(data)}\n\n`);

/** A streamed response, with `send` to add an event and `close` to end it. Neither throws: a visitor who left gets nothing. */
export function eventStream() {
  const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>();
  const writer = writable.getWriter();
  return {
    response: new Response(readable, { headers: { 'content-type': STREAM_TYPE, 'cache-control': 'no-store' } }),
    send: (data: unknown) => writer.write(eventBytes(data)).catch(() => {}),
    close: () => writer.close().catch(() => {}),
  };
}

/** Calls `on` with each event's data, in order, until the stream ends. Anything that isn't an event is skipped. */
export async function readEvents(body: ReadableStream<Uint8Array>, on: (data: unknown) => void): Promise<void> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  const take = (event: string) => {
    for (const line of event.split('\n')) {
      if (!line.startsWith('data: ')) continue;
      let data: unknown;
      try {
        data = JSON.parse(line.slice('data: '.length));
      } catch {
        continue;
      }
      on(data);
    }
  };
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const events = buffer.split('\n\n');
    buffer = events.pop()!;
    events.forEach(take);
  }
  take(buffer + decoder.decode());
}
