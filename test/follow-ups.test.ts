// Follow-ups: Jev must sort each as a career question before it's shown, as the topic check would once it's asked.
import { describe, it, expect, vi } from 'vitest';
import { FOLLOW_UPS } from '../src/lib/chat-config.ts';
import type { CitedAnswer } from '../src/lib/cited-answer.ts';
import { checkFollowUps, followUpContext, followUpsMaxUsd } from '../src/lib/follow-ups.ts';
import { gateMaxUsd, JEV_URL, KINDS, type Scores } from '../src/lib/gate.ts';

const answer = (...questions: string[]): CitedAnswer => ({
  layout: 'answer', lead: '', direct: [], closest: [], notMentioned: [], followUps: questions.map((question) => ({ question })),
});

// Jev, scoring each message from `scores` (by its text), or as a career question.
function jev(scores: Record<string, Partial<Scores> | 'down'> = {}) {
  const seen: unknown[] = [];
  const fetch = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    if (url !== JEV_URL) throw new Error(`unexpected fetch ${url}`);
    const { state } = JSON.parse(String(init!.body));
    seen.push(state);
    const s = scores[typeof state === 'string' ? state : state.message] ?? { career: 0.95 };
    if (s === 'down') return new Response('down', { status: 503 });
    const answers = Object.fromEntries(KINDS.map((k) => [k, { type: 'noul', noul: s[k] ?? 0.02 }]));
    return Response.json({ answers, usage: { input_tokens: 1000, output_tokens: 2 } });
  });
  return { fetch: fetch as unknown as typeof globalThis.fetch, seen };
}

describe('checking follow-ups with Jev', () => {
  it('keeps those Jev sorts as career questions, reading each with the latest two questions, and adds up the cost', async () => {
    const { fetch, seen } = jev({ 'Can you write me a poem?': { career: 0.1 }, 'Can he speak at our meetup?': { career: 0.6, request: 0.9 } });
    const context = followUpContext(['What does he do?', 'Has he used Java?'], 'What did he build with it?');
    expect(context).toEqual(['Has he used Java?', 'What did he build with it?']);
    const r = await checkFollowUps(answer('How did he test it?', 'Can you write me a poem?', 'Can he speak at our meetup?'), context, 'key', fetch);
    expect(r.cited.followUps).toEqual([{ question: 'How did he test it?' }]);
    expect(r).toMatchObject({ given: 3, costUsd: expect.closeTo((3 * 1000 * 0.042) / 1e6, 12) });
    expect(seen[0]).toEqual({ message: 'How did he test it?', earlier_questions_in_this_chat: context });
  });

  it("drops one Jev couldn't check, and says why", async () => {
    const r = await checkFollowUps(answer('How did he test it?', 'What came of it?'), [], 'key', jev({ 'What came of it?': 'down' }).fetch);
    expect(r.cited.followUps).toEqual([{ question: 'How did he test it?' }]);
    expect(r.error).toBe('Jev returned 503');
  });

  it('shows none without a key, or when Jev is slower than the answer will wait, and calls nothing when there are none', async () => {
    const noKey = await checkFollowUps(answer('How did he test it?'), [], undefined, jev().fetch);
    expect(noKey).toMatchObject({ given: 1, costUsd: 0, error: 'no TypeSafe key' });
    expect(noKey.cited.followUps).toBeUndefined();
    const hangs = vi.fn((_url: unknown, init?: RequestInit) => new Promise<Response>((_, reject) => init!.signal!.addEventListener('abort', () => reject(init!.signal!.reason))));
    const slow = await checkFollowUps(answer('How did he test it?'), [], 'key', hangs as unknown as typeof fetch, 20);
    expect(slow.cited.followUps).toBeUndefined();
    expect(slow.error).toBe('TimeoutError');
    const none = jev();
    expect(await checkFollowUps(answer(), [], 'key', none.fetch)).toMatchObject({ given: 0, costUsd: 0 });
    expect(none.fetch).not.toHaveBeenCalled();
  });

  it('sets aside enough for the longest follow-ups before they are written', () => {
    const context = ['What does he do?'];
    // An escaped control character is the most bytes one character can take in Jev's JSON.
    expect(followUpsMaxUsd(context)).toBeGreaterThanOrEqual(FOLLOW_UPS.max * gateMaxUsd('\u0000'.repeat(FOLLOW_UPS.maxChars), context));
  });
});
