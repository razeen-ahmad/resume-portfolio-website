// The topic gate: Jev decides, and any failure lets the question through to Claude.
import { describe, it, expect, vi } from 'vitest';
import { checkTopic, gateMaxUsd, gateState, GATE, JEV_URL } from '../src/lib/gate.ts';

const jev = (noul: number, input_tokens = 1000) =>
  vi.fn(async (_url: string | URL | Request, _init?: RequestInit) =>
    Response.json({ model: 'jev-1.14.0', answers: { career: { type: 'noul', noul } }, usage: { input_tokens, output_tokens: 3 } }),
  );

describe('topic gate', () => {
  it('asks Jev one noul question about the message, with the key and the criteria', async () => {
    const f = jev(0.9);
    await checkTopic('What did Razeen build at Amazon?', [], 'key-123', f as unknown as typeof fetch);
    const [url, init] = f.mock.calls[0];
    expect(url).toBe(JEV_URL);
    expect((init!.headers as Record<string, string>).authorization).toBe('Bearer key-123');
    const body = JSON.parse(init!.body as string);
    expect(body).toEqual({
      model: 'jev-latest',
      state: 'What did Razeen build at Amazon?',
      questions: { career: { type: 'noul', instructions: GATE.question, criteria: { true: GATE.yes, false: GATE.no } } },
    });
  });

  it('passes a career question and prices Jev by input tokens', async () => {
    const r = await checkTopic('Is Razeen a fit for a backend role?', [], 'k', jev(0.93, 1000) as unknown as typeof fetch);
    expect(r).toMatchObject({ verdict: 'career', probability: 0.93 });
    expect(r.costUsd).toBeCloseTo(0.000042, 9);
  });

  it('turns away an off-topic message, with the threshold as the cutoff', async () => {
    expect((await checkTopic('write me a poem about cats', [], 'k', jev(0.04) as unknown as typeof fetch)).verdict).toBe('other');
    expect((await checkTopic('x', [], 'k', jev(GATE.threshold) as unknown as typeof fetch)).verdict).toBe('career');
    expect((await checkTopic('x', [], 'k', jev(GATE.threshold - 0.01) as unknown as typeof fetch)).verdict).toBe('other');
  });

  it('fails open on an error status, a thrown fetch, a bad body or a timeout', async () => {
    const status = vi.fn(async () => new Response('nope', { status: 500 }));
    const thrown = vi.fn(async () => {
      throw new TypeError('network down');
    });
    const badBody = vi.fn(async () => Response.json({ answers: {} }));
    const hang = vi.fn(
      (_u: unknown, init?: RequestInit) =>
        new Promise<Response>((_, reject) => init!.signal!.addEventListener('abort', () => reject(init!.signal!.reason))),
    );
    for (const f of [status, thrown, badBody]) {
      expect((await checkTopic('q', [], 'k', f as unknown as typeof fetch)).verdict).toBe('unknown');
    }
    const timedOut = await checkTopic('q', [], 'k', hang as unknown as typeof fetch, 20);
    expect(timedOut).toMatchObject({ verdict: 'unknown', costUsd: 0, error: 'TimeoutError' });
  });

  it('skips Jev without a key', async () => {
    const f = jev(0.9);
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
