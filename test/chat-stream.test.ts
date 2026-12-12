// The chat's streamed reply: each lookup, then the answer, as server-sent events.
import { describe, it, expect } from 'vitest';
import { eventBytes, eventStream, readEvents, STREAM_TYPE } from '../src/lib/chat-stream.ts';

const EVENTS = [{ step: 'Reading his résumé…' }, { answer: 'An answer', kind: 'answer' }];
const bytes = new Uint8Array([...eventBytes(EVENTS[0]), ...eventBytes(EVENTS[1])]);

const streamOf = (...chunks: Uint8Array[]) =>
  new ReadableStream<Uint8Array>({
    start(c) {
      chunks.forEach((x) => c.enqueue(x));
      c.close();
    },
  });

async function read(body: ReadableStream<Uint8Array>) {
  const seen: unknown[] = [];
  await readEvents(body, (d) => seen.push(d));
  return seen;
}

describe("the chat's streamed reply", () => {
  it('reads every event in order, however the bytes arrive, even split inside a character', async () => {
    for (let cut = 0; cut <= bytes.length; cut++) expect(await read(streamOf(bytes.slice(0, cut), bytes.slice(cut)))).toEqual(EVENTS);
    expect(await read(streamOf(...[...bytes].map((b) => new Uint8Array([b]))))).toEqual(EVENTS);
  });

  it("skips what isn't an event", async () => {
    const noise = new TextEncoder().encode(': a comment\n\ndata: not json\n\nretry: 10\n\n');
    expect(await read(streamOf(noise, bytes))).toEqual(EVENTS);
  });

  it('sends each event as it is added, as a stream proxies pass on as it comes', async () => {
    const s = eventStream();
    expect(s.response.headers.get('content-type')).toBe(STREAM_TYPE);
    expect(s.response.headers.get('cache-control')).toBe('no-store');
    const reading = read(s.response.body!);
    void s.send(EVENTS[0]);
    await s.send(EVENTS[1]);
    await s.close();
    expect(await reading).toEqual(EVENTS);
  });

  it("doesn't throw once the visitor has left", async () => {
    const s = eventStream();
    await s.response.body!.cancel();
    await expect(s.send(EVENTS[0])).resolves.toBeUndefined();
    await expect(s.close()).resolves.toBeUndefined();
  });
});
