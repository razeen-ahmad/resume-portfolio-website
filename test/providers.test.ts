// The one file a provider lives in: what a switch needs, and what it must not break.
import { describe, expect, it } from 'vitest';
import { answerQuestion, chatInstructions, chatTools } from '../src/lib/assistant.ts';
import { ANSWER } from '../src/lib/chat-config.ts';
import { eventBytes } from '../src/lib/chat-stream.ts';
import { content } from '../src/lib/content.ts';
import { callCostUsd } from '../src/lib/cost.ts';
import { connect, openaiClient, PRICES, PROVIDERS, providerOf, type ModelCall } from '../src/lib/providers.ts';
import { PICK } from '../src/lib/resume-pick.ts';

describe('providers', () => {
  it('has the models in use, each with a price, so the spending cap can count them', () => {
    for (const model of [ANSWER.model, PICK.model]) {
      expect(providerOf(model).models).toHaveProperty(model);
      expect(callCostUsd(model, { input_tokens: 1000, output_tokens: 1000 })).toBeGreaterThan(0);
    }
  });
  it('lists each model under one provider, with whole prices and pages the privacy page can link to', () => {
    const names = Object.values(PROVIDERS).flatMap((p) => Object.keys(p.models));
    expect(new Set(names).size).toBe(names.length);
    for (const p of Object.values(PRICES)) for (const usd of [p.input, p.output, p.cacheRead, p.cacheWrite]) expect(usd).toBeGreaterThan(0);
    for (const { privacy } of Object.values(PROVIDERS)) for (const url of [privacy.terms, privacy.retention]) expect(url).toMatch(/^https:\/\//);
  });
  it('connects only with that provider\'s key, and refuses a model it does not know', () => {
    expect(connect(ANSWER.model, {})).toBeNull();
    expect(connect(ANSWER.model, { [providerOf(ANSWER.model).key]: 'test' })).not.toBeNull();
    expect(() => providerOf('no-such-model')).toThrow('providers.ts');
  });
});

// Each reply is the response object OpenAI's last event carries, as its docs show it; no real call is made.
describe('OpenAI', () => {
  const usage = { input_tokens: 5000, input_tokens_details: { cached_tokens: 3000, cache_write_tokens: 500 }, output_tokens: 200 };
  const says = (text: string) => ({ type: 'message', role: 'assistant', content: [{ type: 'output_text', text, annotations: [] }] });
  const done = (output: unknown[], extra = {}) => ({ type: 'response.completed', response: { status: 'completed', output, usage, ...extra } });
  const cut = (reason: string) => ({ type: 'response.incomplete', response: { status: 'incomplete', incomplete_details: { reason }, output: [], usage } });
  function fake(...replies: unknown[]) {
    const sent: { url: string; headers: Record<string, string>; body: any }[] = [];
    const fetchFn = (async (url: string, init: RequestInit) => {
      sent.push({ url, headers: init.headers as Record<string, string>, body: JSON.parse(String(init.body)) });
      const r = replies[Math.min(sent.length, replies.length) - 1];
      if (typeof r === 'number') return new Response('your question was: secret', { status: r });
      return new Response(new Blob([eventBytes({ type: 'response.created', response: {} }), eventBytes(r)]).stream());
    }) as unknown as typeof fetch;
    return { client: openaiClient('sk-test', fetchFn), sent };
  }
  const CALL: ModelCall = { model: 'gpt-6.2-sol', system: 'Rules.', turns: [{ role: 'user', text: 'Hi' }], format: { type: 'object' }, maxTokens: 100, effort: 'low' };

  it('sends the rules first, the answer format, and nothing for OpenAI to keep', async () => {
    const { client, sent } = fake(done([says('{}')]));
    expect(await client.call(CALL)).toMatchObject({ stopped: 'answer', text: '{}', toolCalls: [] });
    expect(sent[0]).toMatchObject({ url: 'https://api.openai.com/v1/responses', headers: { authorization: 'Bearer sk-test' } });
    expect(sent[0].body).toEqual({
      model: 'gpt-6.2-sol', service_tier: 'default', input: [{ role: 'developer', content: 'Rules.' }, { role: 'user', content: 'Hi' }], reasoning: { effort: 'low' }, max_output_tokens: 100,
      text: { format: { type: 'json_schema', name: 'answer', schema: { type: 'object' }, strict: true } }, store: false, stream: true,
    });
  });
  it('passes on the text as it is written', async () => {
    const pieces: string[] = [];
    const events = [...['{"a"', ':1}'].map((delta) => ({ type: 'response.output_text.delta', delta })), done([says('{"a":1}')])];
    const fetchFn = (async () => new Response(new Blob(events.map(eventBytes)).stream())) as unknown as typeof fetch;
    await openaiClient('k', fetchFn).call({ ...CALL, onText: (p) => pieces.push(p) });
    expect(pieces).toEqual(['{"a"', ':1}']);
  });
  it('counts a cached token once, and long prompts at their own rates', async () => {
    const r = await fake(done([says('{}')])).client.call(CALL);
    expect(r.usage).toEqual({ input_tokens: 1500, cache_read_input_tokens: 3000, cache_creation_input_tokens: 500, output_tokens: 200 });
    expect(callCostUsd('gpt-6.2-sol', r.usage)).toBeCloseTo((1500 * 2 + 3000 * 0.1 + 500 * 2.5 + 200 * 10) / 1e6, 12);
    expect(callCostUsd('gpt-6.2-sol', { input_tokens: 300_000, output_tokens: 1000 })).toBeCloseTo((300_000 * 4 + 1000 * 15) / 1e6, 12);
  });
  it('says why it stopped, and fails without repeating what OpenAI said', async () => {
    const stopped = async (r: unknown) => (await fake(r).client.call(CALL)).stopped;
    expect(await stopped(cut('max_output_tokens'))).toBe('cut');
    expect(await stopped(cut('content_filter'))).toBe('refused');
    expect(await stopped(done([{ type: 'message', content: [{ type: 'refusal', refusal: 'No.' }] }]))).toBe('refused');
    await expect(fake(429).client.call(CALL)).rejects.toMatchObject({ status: 429, message: 'OpenAI call failed' });
    await expect(fake({ type: 'response.failed', response: { status: 'failed' } }).client.call(CALL)).rejects.toThrow('OpenAI call failed');
  });
  it('gives up on a reply that never starts, and stops when the visitor leaves', async () => {
    const never = ((_: string, i: RequestInit) => new Promise((_ok, no) => { i.signal!.addEventListener('abort', () => no(new Error('aborted'))); if (i.signal!.aborted) no(new Error('aborted')); })) as unknown as typeof fetch;
    await expect(openaiClient('k', never, 5).call(CALL)).rejects.toThrow('aborted');
    await expect(openaiClient('k', never).call({ ...CALL, signal: AbortSignal.abort() })).rejects.toThrow('aborted');
  });
  it('answers a question through the chat: looks up, gets its own reasoning back, then answers from checked quotes', async () => {
    const thinking = { type: 'reasoning', id: 'rs_1', summary: [], encrypted_content: 'xyz' };
    const lookup = { type: 'function_call', id: 'fc_1', call_id: 'call_1', name: 'get_project', arguments: '{"id":"stress-testing"}' };
    const broken = { ...lookup, id: 'fc_2', call_id: 'call_2', arguments: '{"id":' };
    const answer = { on_topic: true, layout: 'fit', lead: '', items: [{ ask: 'Java', match: 'direct', note: '', evidence: [{ id: 'sde1-jdk17-migration', quote: 'Drove zero-downtime JDK 17 migration' }] }] };
    const { client, sent } = fake(done([thinking, lookup, broken]), done([says(JSON.stringify(answer))]));
    const r = await answerQuestion(client, content, 'Java?', [], new Date('2026-12-30'));
    expect(r).toMatchObject({ kind: 'answer', calls: 2, tools: ['get_project'] });
    expect(sent[0].body.tools.map((t: { name: string }) => t.name)).toEqual(chatTools().map((t) => t.name));
    expect(sent[1].body.input.slice(2, 5)).toEqual([thinking, lookup, broken]);
    expect(sent[1].body.input[5]).toMatchObject({ type: 'function_call_output', call_id: 'call_1', output: expect.stringContaining('stress') });
    expect(sent[1].body.input[6]).toMatchObject({ call_id: 'call_2', output: expect.stringContaining('Invalid input') });
  });
  it("fits the chat's tools and answer format in OpenAI's strict rules and size limits", async () => {
    const { client, sent } = fake(done([says('{}')]));
    await answerQuestion(client, content, 'Java?', [], new Date('2026-12-30'));
    const { tools, text } = sent[0].body;
    let values = 0;
    const walk = (x: any, depth: number) => {
      if (Array.isArray(x)) return x.forEach((y) => walk(y, depth));
      if (!x || typeof x !== 'object') return;
      if (x.type === 'object') {
        expect(x.additionalProperties).toBe(false);
        expect([...(x.required ?? [])].sort()).toEqual(Object.keys(x.properties).sort());
        expect(depth).toBeLessThan(10);
      }
      if (Array.isArray(x.enum)) {
        values += x.enum.length;
        if (x.enum.length > 250) expect(x.enum.join('').length).toBeLessThanOrEqual(15_000);
      }
      for (const v of Object.values(x)) walk(v, x.type === 'object' ? depth + 1 : depth);
    };
    walk(text.format.schema, 0);
    for (const t of tools) walk(t.parameters, 0);
    expect(values).toBeLessThanOrEqual(1000);
  });
});

describe("a provider's own instructions", () => {
  it("follow the shared ones for its models only: Claude's are the shared ones alone", () => {
    const claude = chatInstructions('Razeen', 'claude-sonnet-5-5');
    const gpt = chatInstructions('Razeen', 'gpt-6.2-sol');
    expect(gpt).toBe(`${claude}\n\n${PROVIDERS.openai.instructions}`);
  });
});
