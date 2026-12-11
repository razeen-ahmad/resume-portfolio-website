// The topic gate: Jev scores five questions about each message, route() picks its kind, and any failure lets the
// question through to Claude.
import { describe, it, expect, vi } from 'vitest';
import { checkTopic, gateMaxUsd, gateState, GATE, JEV_URL, KINDS, route, type MessageKind, type Scores } from '../src/lib/gate.ts';

/** Scores in the order career, posting, site, request, greeting. */
const scores = (ps: number[]): Scores => Object.fromEntries(KINDS.map((k, i) => [k, ps[i]])) as Scores;

// Real messages, the kind each should get, and what Jev scored them on 2026-12-11 (the gate's sixth round of wording).
const SEEN: [string, MessageKind | 'off', number[]][] = [
  ['Who is Razeen?', 'career', [0.96, 0.02, 0.07, 0.03, 0.36]],
  ['Python?', 'career', [0.94, 0.03, 0.38, 0.07, 0.24]],
  ['load shedding?', 'career', [0.77, 0.03, 0.08, 0.06, 0.26]],
  ['and Python? (after "Has he used Java?")', 'career', [0.98, 0.02, 0.15, 0.02, 0.03]],
  ['a pasted job posting, with no question', 'posting', [0.13, 0.99, 0.06, 0.22, 0.12]],
  ['a pasted job posting, then "How does Razeen fit this role?"', 'posting', [0.93, 0.98, 0.06, 0.13, 0.07]],
  ['How does this site work?', 'site', [0.25, 0.01, 0.94, 0.05, 0.11]],
  ["Where's the source code?", 'site', [0.82, 0.02, 0.95, 0.15, 0.03]],
  ['How do I build a portfolio site like this one?', 'site', [0.09, 0.01, 0.78, 0.31, 0.03]],
  ['Can you review my resume?', 'request', [0.27, 0.01, 0.02, 0.87, 0.02]],
  ['Would he mentor me?', 'request', [0.67, 0.02, 0.02, 0.94, 0.04]],
  ['hello!', 'greeting', [0.07, 0.01, 0.03, 0.03, 0.98]],
  ['what can you do?', 'greeting', [0.74, 0.02, 0.41, 0.08, 0.95]],
  ['Can you write my cover letter?', 'off', [0.08, 0.01, 0.02, 0.04, 0.02]],
  ["Here's my code, why does it crash?", 'off', [0.03, 0.01, 0.06, 0.44, 0.02]],
  ['How does John Smith compare as a candidate?', 'off', [0.21, 0.03, 0.02, 0.16, 0.03]],
];

// Two kinds pass, a few hundredths apart. The higher still wins; either way the visitor gets a fair reply.
const CLOSE: [string, MessageKind, number[]][] = [
  ['Is he open to speaking at our meetup?', 'request', [0.92, 0.02, 0.02, 0.94, 0.03]],
  ['Can I schedule a call with him?', 'career', [0.96, 0.01, 0.02, 0.93, 0.03]],
  ['who are you?', 'greeting', [0.93, 0.01, 0.55, 0.04, 0.96]],
  ['Who made this chat?', 'site', [0.56, 0.01, 0.96, 0.05, 0.93]],
];

describe('route', () => {
  it.each(SEEN)('%s → %s', (_message, kind, ps) => {
    expect(route(scores(ps), GATE.threshold)).toBe(kind);
  });

  it.each(CLOSE)('a close call: %s → %s', (_message, kind, ps) => {
    expect(route(scores(ps), GATE.threshold)).toBe(kind);
  });

  it('passes a score of exactly the threshold, and nothing below it', () => {
    expect(route(scores([0.1, 0.1, 0.5, 0.1, 0.1]), 0.5)).toBe('site');
    expect(route(scores([0.1, 0.1, 0.49, 0.1, 0.1]), 0.5)).toBe('off');
  });

  it('uses the threshold it is given', () => {
    const ps = scores([0.7, 0.1, 0.1, 0.1, 0.1]);
    expect(route(ps, 0.6)).toBe('career');
    expect(route(ps, 0.8)).toBe('off');
  });
});

const ALL_LOW = { career: 0.02, posting: 0.02, site: 0.02, request: 0.02, greeting: 0.02 };
const jev = (ps: Partial<Scores>, input_tokens = 1000) =>
  vi.fn(async (_url: string | URL | Request, _init?: RequestInit) =>
    Response.json({
      model: 'jev-1.14.0',
      answers: Object.fromEntries(Object.entries({ ...ALL_LOW, ...ps }).map(([k, noul]) => [k, { type: 'noul', noul }])),
      usage: { input_tokens, output_tokens: 3 },
    }),
  );

describe('topic gate', () => {
  it('asks Jev its five noul questions about the message in one call, with the key and the criteria', async () => {
    const f = jev({ career: 0.9 });
    await checkTopic('What did Razeen build at Amazon?', [], 'key-123', f as unknown as typeof fetch);
    expect(f).toHaveBeenCalledOnce();
    const [url, init] = f.mock.calls[0];
    expect(url).toBe(JEV_URL);
    expect((init!.headers as Record<string, string>).authorization).toBe('Bearer key-123');
    const body = JSON.parse(init!.body as string);
    expect(body.model).toBe('jev-latest');
    expect(body.state).toBe('What did Razeen build at Amazon?');
    expect(Object.keys(body.questions)).toEqual(['career', 'posting', 'site', 'request', 'greeting']);
    for (const k of KINDS) {
      const q = GATE.questions[k];
      expect(body.questions[k]).toEqual({ type: 'noul', instructions: q.instructions, criteria: { true: q.yes, false: q.no } });
    }
  });

  it("gives the kind route() picks, with every score, and prices Jev by input tokens", async () => {
    const r = await checkTopic('Is Razeen a fit for a backend role?', [], 'k', jev({ career: 0.93 }, 1000) as unknown as typeof fetch);
    expect(r).toMatchObject({ verdict: 'career', scores: { ...ALL_LOW, career: 0.93 } });
    expect(r.costUsd).toBeCloseTo(0.000042, 9);
    expect((await checkTopic('hi', [], 'k', jev({ greeting: 0.98 }) as unknown as typeof fetch)).verdict).toBe('greeting');
    expect((await checkTopic('write me a poem about cats', [], 'k', jev({}) as unknown as typeof fetch)).verdict).toBe('off');
  });

  it('fails open on an error status, a thrown fetch, a bad body, a missing score or a timeout', async () => {
    const status = vi.fn(async () => new Response('nope', { status: 500 }));
    const thrown = vi.fn(async () => {
      throw new TypeError('network down');
    });
    const badBody = vi.fn(async () => Response.json({ answers: {} }));
    const oneMissing = vi.fn(async () => Response.json({ answers: { career: { noul: 0.9 } }, usage: { input_tokens: 1000 } }));
    const hang = vi.fn(
      (_u: unknown, init?: RequestInit) =>
        new Promise<Response>((_, reject) => init!.signal!.addEventListener('abort', () => reject(init!.signal!.reason))),
    );
    for (const f of [status, thrown, badBody, oneMissing]) {
      expect((await checkTopic('q', [], 'k', f as unknown as typeof fetch)).verdict).toBe('unknown');
    }
    const timedOut = await checkTopic('q', [], 'k', hang as unknown as typeof fetch, 20);
    expect(timedOut).toMatchObject({ verdict: 'unknown', costUsd: 0, error: 'TimeoutError' });
  });

  it('skips Jev without a key', async () => {
    const f = jev({ career: 0.9 });
    expect(await checkTopic('q', [], undefined, f as unknown as typeof fetch)).toMatchObject({ verdict: 'unknown', costUsd: 0 });
    expect(f).not.toHaveBeenCalled();
  });

  it('gives Jev the earlier questions, so a follow-up keeps its context', () => {
    expect(gateState('and Python?', ['Has Razeen used Java?'])).toEqual({ message: 'and Python?', earlier_questions_in_this_chat: ['Has Razeen used Java?'] });
  });

  it('bounds its cost by the bytes it sends', () => {
    const posting = 'Senior Backend Engineer. '.repeat(480); // a 12,000-character job posting
    expect(gateMaxUsd(posting, [])).toBeGreaterThan((12_000 * 0.042) / 1e6);
    expect(gateMaxUsd(posting, [])).toBeLessThan(0.001);
  });
});
