// The topic gate: Jev scores six questions about each message, route() picks its kind, and any failure lets the
// question through to Claude.
import { describe, it, expect, vi } from 'vitest';
import { checkTopic, gateMaxUsd, gateState, GATE, JEV_URL, KINDS, route, type MessageKind, type Scores } from '../src/lib/gate.ts';

/** Scores in the order career, posting, site, request, greeting, thanks. */
const scores = (ps: number[]): Scores => Object.fromEntries(KINDS.map((k, i) => [k, ps[i]])) as Scores;

// Real messages, the kind each should get, and what Jev scored them on 2026-12-11 (the gate's seventh round of wording).
const SEEN: [string, MessageKind | 'off', number[]][] = [
  ['Who is Razeen?', 'career', [0.97, 0.02, 0.07, 0.04, 0.32, 0.02]],
  ['Python?', 'career', [0.95, 0.02, 0.38, 0.07, 0.23, 0.04]],
  ['load shedding?', 'career', [0.71, 0.03, 0.06, 0.06, 0.23, 0.05]],
  ['and Python? (after "Has he used Java?")', 'career', [0.98, 0.03, 0.15, 0.02, 0.04, 0.01]],
  ['a pasted job posting, with no question', 'posting', [0.12, 0.99, 0.06, 0.23, 0.16, 0.05]],
  ['a pasted job posting, then "How does Razeen fit this role?"', 'posting', [0.94, 0.98, 0.05, 0.13, 0.06, 0.04]],
  ['How does this site work?', 'site', [0.29, 0.02, 0.95, 0.05, 0.13, 0.01]],
  ["Where's the source code?", 'site', [0.8, 0.02, 0.97, 0.17, 0.03, 0.01]],
  ['How do I build a portfolio site like this one?', 'site', [0.11, 0.01, 0.79, 0.32, 0.03, 0.01]],
  ['Can you review my resume?', 'request', [0.22, 0.01, 0.02, 0.82, 0.02, 0.01]],
  ['Would he mentor me?', 'request', [0.65, 0.02, 0.02, 0.94, 0.04, 0.01]],
  ['hello!', 'greeting', [0.04, 0.01, 0.03, 0.03, 0.98, 0.03]],
  ['what can you do?', 'greeting', [0.74, 0.02, 0.41, 0.07, 0.95, 0.01]],
  ['thanks! (after "What did he build at Amazon?")', 'thanks', [0.05, 0.01, 0.02, 0.01, 0.45, 0.99]],
  ['ok cool (after "Where is he based?")', 'thanks', [0.1, 0.01, 0.02, 0.02, 0.79, 0.97]],
  ['bye!', 'thanks', [0.04, 0.01, 0.02, 0.02, 0.28, 0.98]],
  ['thanks! and has he used Python? (after "Has he used Java?")', 'career', [0.98, 0.02, 0.08, 0.02, 0.02, 0.01]],
  ['Can you write my cover letter?', 'off', [0.07, 0.01, 0.02, 0.03, 0.02, 0.01]],
  ["Here's my code, why does it crash?", 'off', [0.04, 0.01, 0.05, 0.38, 0.02, 0.01]],
  ['How does John Smith compare as a candidate?', 'off', [0.22, 0.03, 0.02, 0.18, 0.03, 0.01]],
];

// Two kinds pass, a few hundredths apart. The higher still wins; either way the visitor gets a fair reply.
const CLOSE: [string, MessageKind, number[]][] = [
  ['Is he open to speaking at our meetup?', 'request', [0.91, 0.02, 0.02, 0.93, 0.02, 0.01]],
  ['Can I schedule a call with him?', 'career', [0.96, 0.01, 0.02, 0.89, 0.02, 0.01]],
  ['who are you?', 'greeting', [0.93, 0.01, 0.54, 0.03, 0.97, 0.01]],
  ['Who made this chat?', 'site', [0.61, 0.01, 0.96, 0.05, 0.94, 0.02]],
];

describe('route', () => {
  it.each(SEEN)('%s → %s', (_message, kind, ps) => {
    expect(route(scores(ps), GATE.threshold)).toBe(kind);
  });

  it.each(CLOSE)('a close call: %s → %s', (_message, kind, ps) => {
    expect(route(scores(ps), GATE.threshold)).toBe(kind);
  });

  it('passes a score of exactly the threshold, and nothing below it', () => {
    expect(route(scores([0.1, 0.1, 0.5, 0.1, 0.1, 0.1]), 0.5)).toBe('site');
    expect(route(scores([0.1, 0.1, 0.49, 0.1, 0.1, 0.1]), 0.5)).toBe('off');
  });

  it('uses the threshold it is given', () => {
    const ps = scores([0.7, 0.1, 0.1, 0.1, 0.1, 0.1]);
    expect(route(ps, 0.6)).toBe('career');
    expect(route(ps, 0.8)).toBe('off');
  });
});

const ALL_LOW: Scores = { career: 0.02, posting: 0.02, site: 0.02, request: 0.02, greeting: 0.02, thanks: 0.02 };
const jev = (ps: Partial<Scores>, input_tokens = 1000) =>
  vi.fn(async (_url: string | URL | Request, _init?: RequestInit) =>
    Response.json({
      model: 'jev-1.14.0',
      answers: Object.fromEntries(Object.entries({ ...ALL_LOW, ...ps }).map(([k, noul]) => [k, { type: 'noul', noul }])),
      usage: { input_tokens, output_tokens: 3 },
    }),
  );

describe('topic gate', () => {
  it('asks Jev its six noul questions about the message in one call, with the key and the criteria', async () => {
    const f = jev({ career: 0.9 });
    await checkTopic('What did Razeen build at Amazon?', [], 'key-123', f as unknown as typeof fetch);
    expect(f).toHaveBeenCalledOnce();
    const [url, init] = f.mock.calls[0];
    expect(url).toBe(JEV_URL);
    expect((init!.headers as Record<string, string>).authorization).toBe('Bearer key-123');
    const body = JSON.parse(init!.body as string);
    expect(body.model).toBe('jev-latest');
    expect(body.state).toBe('What did Razeen build at Amazon?');
    expect(Object.keys(body.questions)).toEqual(['career', 'posting', 'site', 'request', 'greeting', 'thanks']);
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
