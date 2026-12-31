// /api/chat end to end, with fakes for Turnstile, Jev, Claude and the ledger.
import { describe, it, expect, vi } from 'vitest';
import type Anthropic from '@anthropic-ai/sdk';
import { anthropicClient, PRICES, type ModelClient } from '../src/lib/providers.ts';
import type { CitedAnswer } from '../src/lib/cited-answer.ts';
import { memoryStore, reserve, settle, status } from '../src/lib/budget.ts';
import { ANSWER, CONTACT_REPLY, ERROR_REPLY, GREETING_REPLY, NOT_HUMAN_REPLY, OFF_TOPIC_REPLY, PAUSED_REPLY, SITE_REPLY, STEPS, THANKS_REPLY } from '../src/lib/chat-config.ts';
import { eventBytes, readEvents, STREAM_TYPE } from '../src/lib/chat-stream.ts';
import { content } from '../src/lib/content.ts';
import { JEV_URL, type Scores } from '../src/lib/gate.ts';
import { SITEVERIFY_URL } from '../src/lib/turnstile.ts';
import { handleChat, type ChatEnv } from '../src/worker/chat.ts';
import { localAnswers } from '../src/worker/index.ts';

const NOW = new Date('2026-12-07T12:00:00Z');
const ENV: ChatEnv = { CHAT_ENABLED: 'true', CHAT_BUDGET_USD: '5.00', TURNSTILE_SITE_KEY: 'site-key', TURNSTILE_SECRET_KEY: 'secret', TYPESAFE_API_KEY: 'ts-key' };
const QUESTION = 'Has Razeen worked on payments?';
const HAIKU_USAGE = { input_tokens: 4000, output_tokens: 300 };
const PAYMENTS = { ask: 'Payments', match: 'direct', note: '', evidence: [{ id: 'summary-amazon', quote: 'working on a payments platform' }] };
const PAYMENTS_TEXT = 'Direct match\n\nPayments\n- “working on a payments platform”';

// Jev's scores, low on every question but those a test sets. By default the message is a career question.
const LOW: Scores = { career: 0.02, posting: 0.02, site: 0.02, request: 0.02, greeting: 0.02, thanks: 0.02 };

type Lookup = [name: string, input: Record<string, unknown>];

// `lookups`: Claude's first call makes these, and its second answers.
// `followUps`: the answer's, with Jev's scores for any one that isn't a career question in `scoresFor`.
function setup(o: { human?: boolean; scores?: Partial<Scores> | 'error'; claude?: 'answer' | 'off_topic' | 'throw' | null; lookups?: Lookup[]; followUps?: { question: string; item: string }[]; scoresFor?: Record<string, Partial<Scores>> } = {}) {
  const store = memoryStore();
  const ledger = {
    reserve: vi.fn(async (id: string, amount: number, cap: number) => reserve(store, id, amount, cap, NOW.getTime())),
    settle: vi.fn(async (id: string, actual: number) => settle(store, id, actual)),
  };
  const fetch = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    if (url === SITEVERIFY_URL) return Response.json({ success: o.human ?? true });
    if (url === JEV_URL) {
      if (o.scores === 'error') return new Response('down', { status: 503 });
      const { state } = JSON.parse(String(init?.body));
      const message = typeof state === 'string' ? state : state.message;
      const ps = { ...LOW, ...(o.scoresFor?.[message] ?? o.scores ?? { career: 0.95 }) };
      const answers = Object.fromEntries(Object.entries(ps).map(([k, noul]) => [k, { type: 'noul', noul }]));
      return Response.json({ answers, usage: { input_tokens: 500, output_tokens: 2 } });
    }
    throw new Error(`unexpected fetch ${url}`);
  });
  const create = vi.fn(async (_p: Anthropic.MessageStreamParams) => {
    if (o.claude === 'throw') throw new Error('overloaded');
    if (o.lookups && create.mock.calls.length === 1) {
      const content = o.lookups.map(([name, input], i) => ({ type: 'tool_use', id: `tu_${i}`, name, input }));
      return { id: 'm', type: 'message', role: 'assistant', model: 'claude-haiku-5-5', stop_reason: 'tool_use', stop_sequence: null, usage: HAIKU_USAGE, content } as unknown as Anthropic.Message;
    }
    const t = JSON.stringify(o.claude === 'off_topic' ? { on_topic: false, items: [] } : { on_topic: true, layout: 'fit', lead: '', items: [PAYMENTS], ...(o.followUps ? { follow_ups: o.followUps } : {}) });
    return { id: 'm', type: 'message', role: 'assistant', model: 'claude-haiku-5-5', stop_reason: 'end_turn', stop_sequence: null, usage: HAIKU_USAGE, content: [{ type: 'text', text: t, citations: null }] } as unknown as Anthropic.Message;
  });
  const model: ModelClient | null = o.claude === null ? null : anthropicClient({ messages: { stream: (p) => ({ on: () => {}, finalMessage: () => create(p) }) } });
  const logs: Record<string, unknown>[] = [];
  const deps = { content, ledger, model, fetch: fetch as unknown as typeof globalThis.fetch, now: NOW, log: (e: Record<string, unknown>) => logs.push(e) };
  return { store, ledger, fetch, create, logs, deps };
}

const post = (body: unknown) =>
  new Request('https://razeenahmad.com/api/chat', { method: 'POST', headers: { 'content-type': 'application/json' }, body: typeof body === 'string' ? body : JSON.stringify(body) });
const ask = (extra: Record<string, unknown> = {}) => post({ question: QUESTION, turnstileToken: 'tok', ...extra });
type Reply = { answer: string; kind: string };
// A reply as the page reads it: Claude's streams a phrase for each lookup, then the answer; every other is one JSON.
async function json(res: Response) {
  if (!res.headers.get('content-type')?.startsWith(STREAM_TYPE)) return { status: res.status, streamed: false, steps: [] as string[], last: undefined, ...((await res.json()) as Reply) };
  const events: Record<string, unknown>[] = [];
  await readEvents(res.body!, (e) => events.push(e as Record<string, unknown>));
  const steps = events.flatMap((e) => (typeof e.step === 'string' ? [e.step] : []));
  return { status: res.status, streamed: true, steps, last: events.at(-1), ...(events.at(-1) as Reply) };
}

describe('/api/chat', () => {
  it('tells the page whether the chat is on, and its Turnstile site key', async () => {
    const res = await handleChat(new Request('https://razeenahmad.com/api/chat'), ENV, setup().deps);
    expect(await res.json()).toEqual({ enabled: true, siteKey: 'site-key' });
  });

  it('is paused when switched off, and calls nothing', async () => {
    const s = setup();
    const r = await json(await handleChat(ask(), { ...ENV, CHAT_ENABLED: 'false' }, s.deps));
    expect(r).toMatchObject({ kind: 'paused', answer: PAUSED_REPLY });
    expect(s.fetch).not.toHaveBeenCalled();
    expect(s.ledger.reserve).not.toHaveBeenCalled();
  });

  it('refuses bad input before anything is called', async () => {
    const s = setup();
    const bad = [
      'not json',
      { turnstileToken: 'tok' },
      { question: 'x'.repeat(25_001), turnstileToken: 'tok' },
      { question: QUESTION },
      { question: QUESTION, turnstileToken: 'tok', history: [{ role: 'user', content: 'only half a turn' }] },
      { question: QUESTION, turnstileToken: 'tok', history: [{ role: 'user', content: { html: '<b>' } }, { role: 'assistant', content: 'x' }] },
      { question: QUESTION, turnstileToken: 'tok', history: Array.from({ length: 6 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', content: 'x' })) },
      { question: QUESTION, turnstileToken: 'tok', history: [{ role: 'user', content: 'x'.repeat(33_001) }, { role: 'assistant', content: 'x' }] },
    ];
    for (const b of bad) expect((await json(await handleChat(post(b), ENV, s.deps))).status).toBe(400);
    expect(s.fetch).not.toHaveBeenCalled();
  });

  it('accepts a 25,000-character job posting, and a follow-up on it', async () => {
    const posting = 'x'.repeat(25_000);
    expect((await json(await handleChat(ask({ question: posting }), ENV, setup().deps))).kind).toBe('answer');
    const history = [{ role: 'user', content: posting }, { role: 'assistant', content: 'x'.repeat(8_000) }];
    expect((await json(await handleChat(ask({ history }), ENV, setup().deps))).kind).toBe('answer');
  });

  it('stops at a failed bot check, spending nothing', async () => {
    const s = setup({ human: false });
    const r = await json(await handleChat(ask(), ENV, s.deps));
    expect(r).toMatchObject({ status: 403, kind: 'error', answer: NOT_HUMAN_REPLY });
    expect(s.ledger.reserve).not.toHaveBeenCalled();
    expect(s.create).not.toHaveBeenCalled();
  });

  it('is paused when the question could take spending past the cap, calling neither Jev nor Claude', async () => {
    const s = setup();
    s.store.setSpent(4.99);
    const r = await json(await handleChat(ask(), ENV, s.deps));
    expect(r).toMatchObject({ kind: 'paused', answer: PAUSED_REPLY });
    expect(s.fetch.mock.calls.map((c) => c[0])).toEqual([SITEVERIFY_URL]);
    expect(s.create).not.toHaveBeenCalled();
    expect(status(s.store, NOW.getTime())).toEqual({ spentUsd: 4.99, reservedUsd: 0 });
  });

  it('is paused with no valid budget', async () => {
    const r = await json(await handleChat(ask(), { ...ENV, CHAT_BUDGET_USD: undefined }, setup().deps));
    expect(r.kind).toBe('paused');
  });

  it('answers off-topic messages with the fixed reply, without Claude, paying only for Jev', async () => {
    const s = setup({ scores: {} });
    const r = await json(await handleChat(ask({ question: 'write me a poem about cats' }), ENV, s.deps));
    expect(r).toMatchObject({ kind: 'off_topic', answer: OFF_TOPIC_REPLY });
    expect(s.create).not.toHaveBeenCalled();
    expect(status(s.store, NOW.getTime()).spentUsd).toBeCloseTo((500 * 0.042) / 1e6, 12);
  });

  it('answers a question about the site, a greeting or thanks with its fixed reply, without Claude, paying only for Jev', async () => {
    for (const [question, scores, answer] of [
      ['How does this chat work?', { site: 0.94, career: 0.25 }, SITE_REPLY],
      ['hello!', { greeting: 0.98 }, GREETING_REPLY],
      ['thanks!', { thanks: 0.99, greeting: 0.45 }, THANKS_REPLY],
    ] as const) {
      const s = setup({ scores });
      expect(await json(await handleChat(ask({ question }), ENV, s.deps))).toMatchObject({ status: 200, kind: 'answer', answer });
      expect(s.create).not.toHaveBeenCalled();
      expect(status(s.store, NOW.getTime()).spentUsd).toBeCloseTo((500 * 0.042) / 1e6, 12);
    }
  });

  it("sends a request of Razeen to Claude, and gives his contact line when the site has nothing for it", async () => {
    const mentor = setup({ scores: { request: 0.94, career: 0.67 } });
    expect((await json(await handleChat(ask({ question: 'Would he mentor me?' }), ENV, mentor.deps))).answer).toBe(PAYMENTS_TEXT);
    const review = setup({ scores: { request: 0.87 }, claude: 'off_topic' });
    const r = await json(await handleChat(ask({ question: 'Can you review my resume?' }), ENV, review.deps));
    expect(r).toMatchObject({ kind: 'answer', answer: CONTACT_REPLY });
    expect(review.create).toHaveBeenCalledOnce();
    expect(review.logs[0]).toMatchObject({ kind: 'answer', gate: 'request', answer: 'off_topic' });
    // A request that career outscored still gets the contact line, and a question that isn't one doesn't.
    const meetup = setup({ scores: { career: 0.95, request: 0.94 }, claude: 'off_topic' });
    expect((await json(await handleChat(ask({ question: 'Is he open to speaking at our meetup?' }), ENV, meetup.deps))).answer).toBe(CONTACT_REPLY);
    const declined = setup({ scores: { career: 0.9, request: 0.3 }, claude: 'off_topic' });
    expect((await json(await handleChat(ask(), ENV, declined.deps))).answer).toBe(OFF_TOPIC_REPLY);
  });

  it('answers a career question and settles what Jev and Claude cost', async () => {
    const s = setup();
    const r = await json(await handleChat(ask(), ENV, s.deps));
    expect(r).toMatchObject({ status: 200, kind: 'answer', answer: PAYMENTS_TEXT });
    expect((r as unknown as { cited: { direct: { ask: string }[] } }).cited.direct[0].ask).toBe('Payments');
    const claude = (4000 * PRICES[ANSWER.model].input + 300 * PRICES[ANSWER.model].output) / 1e6;
    expect(status(s.store, NOW.getTime())).toEqual({ spentUsd: expect.closeTo(claude + (500 * 0.042) / 1e6, 12), reservedUsd: 0 });
  });

  it('goes on to Claude when Jev fails, or has no key', async () => {
    for (const [o, env] of [[{ scores: 'error' as const }, ENV], [{}, { ...ENV, TYPESAFE_API_KEY: undefined }]] as const) {
      const s = setup(o);
      expect((await json(await handleChat(ask(), env, s.deps))).kind).toBe('answer');
      expect(s.create).toHaveBeenCalledTimes(1);
    }
  });

  it("passes on Claude's own off-topic reply", async () => {
    expect((await json(await handleChat(ask(), ENV, setup({ claude: 'off_topic' }).deps))).kind).toBe('off_topic');
  });

  it('reports an error when Claude fails, counting the failed call at its maximum', async () => {
    const s = setup({ claude: 'throw' });
    const r = await json(await handleChat(ask(), ENV, s.deps));
    // The reply streams, so its status went out before Claude failed: the answer says so instead.
    expect(r).toMatchObject({ status: 200, kind: 'error', answer: ERROR_REPLY });
    const { spentUsd, reservedUsd } = status(s.store, NOW.getTime());
    expect(reservedUsd).toBe(0);
    expect(spentUsd).toBeGreaterThan((4000 * 0.1 + 2000 * 0.5) / 1e6); // at least the overhead and a long reply
  });

  it('spends nothing without an Anthropic key', async () => {
    const s = setup({ claude: null });
    expect((await json(await handleChat(ask(), ENV, s.deps))).status).toBe(503);
    expect(s.ledger.reserve).not.toHaveBeenCalled();
  });

  it('streams a phrase for each lookup as Claude makes it, then the answer; other replies are one JSON', async () => {
    const s = setup({ lookups: [['find_experience', { query: 'payments' }], ['get_resume', {}], ['get_project', { id: 'nope' }]] });
    const r = await json(await handleChat(ask(), ENV, s.deps));
    // An unknown project gets no phrase: the wait never names what isn't on the site.
    expect(r.steps).toEqual([STEPS.find_experience('payments'), STEPS.get_resume]);
    expect(r.last).toMatchObject({ kind: 'answer', answer: PAYMENTS_TEXT });
    expect(s.logs).toHaveLength(1);
    expect(status(s.store, NOW.getTime()).reservedUsd).toBe(0);
    expect((await json(await handleChat(ask({ question: 'hello!' }), ENV, setup({ scores: { greeting: 0.98 } }).deps))).streamed).toBe(false);
  });

  it('asks the Worker to keep running until the answer is settled and logged', async () => {
    const s = setup();
    const kept: Promise<unknown>[] = [];
    const res = await handleChat(ask(), ENV, { ...s.deps, waitUntil: (p) => kept.push(p) });
    expect(kept).toHaveLength(1);
    await json(res);
    await kept[0];
    expect(s.logs[0]).toMatchObject({ kind: 'answer' });
    expect(s.ledger.settle).toHaveBeenCalledOnce();
  });

  it('has Jev check the follow-ups before the answer goes, keeping career questions, and counts and logs it', async () => {
    const followUps = [{ question: 'What did he build for payments?', item: 'Payments' }, { question: 'Will he review my startup idea?', item: '' }];
    const s = setup({ followUps, scoresFor: { 'Will he review my startup idea?': { request: 0.9 } } });
    const r = await json(await handleChat(ask({ history: [{ role: 'user', content: 'Where does he work?' }, { role: 'assistant', content: 'Amazon.' }] }), ENV, s.deps));
    expect((r.last as { cited: CitedAnswer }).cited.followUps).toEqual([{ question: 'What did he build for payments?', item: 'Payments' }]);
    // Each read with the visitor's latest two questions, as Jev will read it once asked.
    const states = s.fetch.mock.calls.filter((c) => c[0] === JEV_URL).map((c) => JSON.parse(String(c[1]!.body)).state);
    expect(states.slice(1)).toEqual(followUps.map((f) => ({ message: f.question, earlier_questions_in_this_chat: ['Where does he work?', QUESTION] })));
    expect(s.logs[0]).toMatchObject({ kind: 'answer', followUps: { given: 2, shown: 1 } });
    const jevUsd = (3 * 500 * 0.042) / 1e6;
    const claude = (4000 * PRICES[ANSWER.model].input + 300 * PRICES[ANSWER.model].output) / 1e6;
    expect(status(s.store, NOW.getTime())).toEqual({ spentUsd: expect.closeTo(claude + jevUsd, 12), reservedUsd: 0 });
  });

  it('stops the answer when the visitor leaves, settling what it cost and logging it as left', async () => {
    const s = setup({ lookups: [['get_resume', {}]] });
    let calls = 0;
    // The first call looks something up; the second, the answer, is still being written when the visitor leaves.
    const model = anthropicClient({
      messages: {
        stream: (p, o) => ({
          on: () => {},
          finalMessage: () => (++calls === 1 ? s.create(p) : new Promise((_, reject) => o?.signal?.addEventListener('abort', () => reject(new Error('aborted'))))),
        }),
      },
    });
    const kept: Promise<unknown>[] = [];
    const visit = new AbortController(); // Cloudflare aborts the request's signal when the visitor disconnects
    const request = new Request(ask(), { signal: visit.signal });
    const res = await handleChat(request, ENV, { ...s.deps, model, waitUntil: (p) => kept.push(p) });
    const reader = res.body!.getReader();
    await reader.read(); // the lookup's phrase
    visit.abort(); // the page closes
    await kept[0];
    expect(calls).toBe(2); // no call after the visitor left
    expect(s.logs).toEqual([expect.objectContaining({ kind: 'left', gate: 'career', calls: 2 })]);
    const { spentUsd, reservedUsd } = status(s.store, NOW.getTime());
    expect(reservedUsd).toBe(0);
    // Jev, the first call and the cut-off one at its maximum: less than the five rounds reserved.
    expect(spentUsd).toBeGreaterThan(0);
    expect(spentUsd).toBeLessThan(s.ledger.reserve.mock.calls[0][1] / 2);
  });

  it('locally, takes answers from the subscription bridge instead of the API, with everything else as on the site', async () => {
    const s = setup({ claude: null });
    const tokens = { input: 0, cacheRead: 0, cacheWrite: 0, output: 0, mostOutput: 0 };
    const answer = vi.fn(async (_q: string, _h: unknown, onTool?: (name: string, input: unknown) => void) => {
      onTool?.('get_resume', {});
      return { kind: 'answer' as const, text: 'From the bridge', costUsd: 0.05, tokens, calls: 2, tools: ['find_experience'] };
    });
    const r = await json(await handleChat(ask(), ENV, { ...s.deps, answer }));
    expect(r).toMatchObject({ kind: 'answer', answer: 'From the bridge', steps: [STEPS.get_resume] });
    expect(answer).toHaveBeenCalledOnce();
    expect(s.fetch.mock.calls.map((c) => c[0])).toEqual([SITEVERIFY_URL, JEV_URL]); // the bot check and Jev still run
    expect(status(s.store, NOW.getTime()).spentUsd).toBeGreaterThan(0.05); // and the budget counts it
    expect(localAnswers('http://localhost:8788')).toBeTypeOf('function');
    for (const url of [undefined, 'https://example.com', 'http://localhost.example.com:8788', 'http://10.0.0.1:8788']) expect(localAnswers(url)).toBeUndefined();
  });

  it("locally, passes on each lookup the bridge reports, then its result", async () => {
    const result = { kind: 'answer', text: 'From the bridge', costUsd: 0.05, tokens: { input: 0, cacheRead: 0, cacheWrite: 0, output: 0, mostOutput: 0 }, calls: 2, tools: ['get_resume'] };
    const body = new Blob([eventBytes({ tool: { name: 'get_resume', input: {} } }), eventBytes({ result })]).stream();
    vi.stubGlobal('fetch', vi.fn(async () => new Response(body, { headers: { 'content-type': STREAM_TYPE } })));
    try {
      const seen: unknown[] = [];
      expect(await localAnswers('http://localhost:8788')!('q', [], (name, input) => seen.push([name, input]))).toEqual(result);
      expect(seen).toEqual([['get_resume', {}]]);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('never logs the question', async () => {
    const career = setup();
    const poem = setup({ scores: {} });
    await json(await handleChat(ask(), ENV, career.deps));
    await json(await handleChat(ask({ question: 'write me a poem about cats' }), ENV, poem.deps));
    expect(career.logs[0]).toMatchObject({ kind: 'answer', gate: 'career', scores: { ...LOW, career: 0.95 }, calls: 1 });
    expect(poem.logs[0]).toMatchObject({ kind: 'off_topic', gate: 'off', scores: LOW });
    expect(JSON.stringify(career.logs)).not.toContain('payments');
    expect(JSON.stringify(poem.logs)).not.toContain('poem');
  });
});
