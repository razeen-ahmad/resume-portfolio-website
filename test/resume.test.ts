// /api/resume end to end, with fakes for Turnstile, Claude and the ledger.
import type Anthropic from '@anthropic-ai/sdk';
import { describe, expect, it, vi } from 'vitest';
import { anthropicClient, type ModelClient } from '../src/lib/providers.ts';
import { memoryStore, reserve, settle, status } from '../src/lib/budget.ts';
import { NOT_HUMAN_REPLY } from '../src/lib/chat-config.ts';
import { content } from '../src/lib/content.ts';
import { POSTING_CHARS, POSTING_ERROR, POSTING_PAUSED } from '../src/lib/resume-config.ts';
import { PICK, pickMaxUsd, pickPrompt, pickSchema } from '../src/lib/resume-pick.ts';
import type { ChatEnv } from '../src/worker/chat.ts';
import { localPicks } from '../src/worker/index.ts';
import { handleResume } from '../src/worker/resume.ts';

const versions = content.resumes.versions;
const ENV: ChatEnv = { CHAT_ENABLED: 'true', CHAT_BUDGET_USD: '5.00', TURNSTILE_SECRET_KEY: 'secret' };
const POSTING = 'Zanzibar Robotics seeks an engineer to build LLM agents.';
const USAGE = { input_tokens: 2000, output_tokens: 100 };
const COST = (2000 * 2 + 100 * 10) / 1e6;

function setup(o: { human?: boolean; says?: string; stop?: string; claude?: 'throw' | null; ledger?: 'down' } = {}) {
  const store = memoryStore();
  const ledger = {
    reserve: vi.fn(async (id: string, amount: number, cap: number) => {
      if (o.ledger === 'down') throw new Error('down');
      return reserve(store, id, amount, cap, 0);
    }),
    settle: vi.fn(async (id: string, usd: number) => settle(store, id, usd)),
  };
  const create = vi.fn(async (_: Anthropic.MessageStreamParams) => {
    if (o.claude === 'throw') throw new Error('overloaded');
    return { stop_reason: o.stop ?? 'end_turn', usage: USAGE, content: [{ type: 'text', text: o.says ?? '{"version":"ai-engineering"}' }] } as unknown as Anthropic.Message;
  });
  const model: ModelClient | null = o.claude === null ? null : anthropicClient({ messages: { stream: (p) => ({ on: () => {}, finalMessage: () => create(p) }) } });
  const logs: Record<string, unknown>[] = [];
  const fetch = vi.fn(async () => Response.json({ success: o.human ?? true })) as unknown as typeof globalThis.fetch;
  return { store, ledger, create, logs, fetch, deps: { versions, ledger, model, fetch, log: (e: Record<string, unknown>) => logs.push(e) } };
}
const post = (body: unknown = { posting: POSTING, turnstileToken: 'tok' }) =>
  new Request('https://razeenahmad.com/api/resume', { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body) });

describe('/api/resume', () => {
  it('names the version Claude picks, and counts what it cost', async () => {
    const s = setup();
    const res = await handleResume(post(), ENV, s.deps);
    expect(await res.json()).toEqual({ kind: 'version', file: 'a' });
    expect(status(s.store, 0)).toEqual({ spentUsd: COST, reservedUsd: 0 });
    const sent = s.create.mock.calls[0][0];
    expect(sent.model).toBe(PICK.model);
    expect(sent.output_config?.format?.schema).toEqual(pickSchema(versions));
    expect(JSON.stringify(sent.messages)).toContain(POSTING);
  });

  it('gives no version when none fits', async () => {
    expect(await (await handleResume(post(), ENV, setup({ says: '{"version":"none"}' }).deps)).json()).toEqual({ kind: 'version', file: null });
  });

  it('never logs the posting', async () => {
    for (const s of [setup(), setup({ claude: 'throw' }), setup({ says: POSTING }), setup({ human: false })]) {
      await handleResume(post(), ENV, s.deps);
      expect(s.logs).toHaveLength(1);
      expect(JSON.stringify(s.logs)).not.toContain('Zanzibar');
    }
  });

  // The privacy page's résumé section says exactly this. If one of these has to change, change the page first.
  it('sends the posting to Claude alone, and logs only what the privacy page lists', async () => {
    const listed = ['kind', 'reason', 'version', 'ms', 'costUsd', 'maxUsd']; // how it went, which résumé, how long, any error, the cost
    for (const s of [setup(), setup({ says: '{"version":"none"}' }), setup({ claude: 'throw' }), setup({ human: false }), setup({ ledger: 'down' })]) {
      await handleResume(post(), ENV, s.deps);
      for (const entry of s.logs) for (const key of Object.keys(entry)) expect(listed).toContain(key);
      const elsewhere = [...vi.mocked(s.fetch).mock.calls, ...s.ledger.reserve.mock.calls, ...s.ledger.settle.mock.calls];
      expect(elsewhere.length).toBeGreaterThan(0);
      expect(JSON.stringify(elsewhere)).not.toContain('Zanzibar');
    }
  });

  it('spends nothing when paused, over budget, refused or malformed', async () => {
    const cases: [ReturnType<typeof setup>, ChatEnv, Request, number, string | undefined][] = [
      [setup(), { ...ENV, CHAT_ENABLED: 'false' }, post(), 200, POSTING_PAUSED],
      [setup(), { ...ENV, CHAT_BUDGET_USD: '0.001' }, post(), 200, POSTING_PAUSED],
      [setup({ human: false }), ENV, post(), 403, NOT_HUMAN_REPLY],
      [setup({ claude: null }), ENV, post(), 503, POSTING_ERROR],
      [setup({ ledger: 'down' }), ENV, post(), 503, POSTING_ERROR],
      [setup(), ENV, post('not json'), 400, undefined],
      [setup(), ENV, post('null'), 400, undefined],
      [setup(), ENV, post({ posting: '  ', turnstileToken: 'tok' }), 400, undefined],
      [setup(), ENV, post({ posting: POSTING }), 400, undefined],
      [setup(), ENV, post({ posting: 'x'.repeat(POSTING_CHARS + 1), turnstileToken: 'tok' }), 400, undefined],
      [setup(), ENV, post('x'.repeat(3 * POSTING_CHARS)), 413, undefined],
    ];
    for (const [s, env, request, code, message] of cases) {
      const res = await handleResume(request, env, s.deps);
      const body = (await res.json()) as { kind: string; message: string };
      expect(res.status).toBe(code);
      if (message) expect(body.message).toBe(message);
      expect(s.create).not.toHaveBeenCalled();
      expect(status(s.store, 0)).toEqual({ spentUsd: 0, reservedUsd: 0 });
    }
    expect((await handleResume(new Request('https://razeenahmad.com/api/resume'), ENV, setup().deps)).status).toBe(405);
  });

  it('counts a failed call at its maximum, and one cut off or unreadable at its cost', async () => {
    const max = pickMaxUsd(versions, POSTING);
    for (const [s, usd] of [[setup({ claude: 'throw' }), max], [setup({ stop: 'max_tokens' }), COST], [setup({ says: '{"version":"sales"}' }), COST]] as const) {
      const res = await handleResume(post(), ENV, s.deps);
      expect(res.status).toBe(500);
      expect(status(s.store, 0).spentUsd).toBeCloseTo(usd, 10);
    }
  });

  it('sets aside at least what the longest posting could cost', () => {
    const longest = '漢'.repeat(POSTING_CHARS); // three bytes, and up to three tokens, each
    expect(pickMaxUsd(versions, longest)).toBeGreaterThan((3 * POSTING_CHARS * 2 + PICK.maxTokens * 10) / 1e6);
    expect(pickMaxUsd(versions, longest)).toBeLessThan(0.25);
    expect(pickPrompt(versions, POSTING)).toContain('- platform-reliability: ');
  });

  it('takes local matches from this machine only', () => {
    expect(localPicks('http://127.0.0.1:8788')).toBeTypeOf('function');
    expect(localPicks('https://example.com')).toBeUndefined();
    expect(localPicks(undefined)).toBeUndefined();
  });
});
