// The answer step: Claude with the MCP's tools, run in-process, within the caps.
import { describe, it, expect } from 'vitest';
import type Anthropic from '@anthropic-ai/sdk';
import { answerFormat, answerMaxUsd, answerQuestion, callMaxUsd, chatInstructions, chatTools, TOOL_OUTPUT_MAX_BYTES } from '../src/lib/assistant.ts';
import { citable } from '../src/lib/blocks.ts';
import { ANSWER, notChecked, OFF_TOPIC_REPLY } from '../src/lib/chat-config.ts';
import { content } from '../src/lib/content.ts';
import { callCostUsd } from '../src/lib/cost.ts';
import { anthropicClient, type AnthropicMessages } from '../src/lib/providers.ts';
import type { CitedAnswer } from '../src/lib/cited-answer.ts';
import { toolResult, toolText } from '../src/lib/tool-results.ts';
import { serverInstructions, TOOLS } from '../src/lib/tools.ts';

const NOW = new Date('2026-12-07T12:00:00Z');
const usage = { input_tokens: 3000, output_tokens: 200 };

const message = (stop_reason: Anthropic.StopReason, blocks: unknown[]) =>
  ({ id: 'msg', type: 'message', role: 'assistant', model: ANSWER.model, stop_reason, stop_sequence: null, usage, content: blocks }) as unknown as Anthropic.Message;
const text = (t: string, stop: Anthropic.StopReason = 'end_turn') => message(stop, [{ type: 'text', text: t, citations: null }]);
const JAVA = { ask: 'Java', match: 'direct', note: '', evidence: [{ id: 'sde1-jdk17-migration', quote: 'Drove zero-downtime JDK 17 migration' }] };
const answer = (items: unknown[] = [JAVA], on_topic = true) => text(JSON.stringify({ on_topic, layout: 'fit', lead: '', items }));
const tools = (...calls: [string, Record<string, unknown>][]) =>
  message('tool_use', calls.map(([name, input], i) => ({ type: 'tool_use', id: `tu_${i}`, name, input, caller: { type: 'direct' } })));

/** A fake client that replies from a script, and records what it was sent. */
function fake(...replies: (Anthropic.Message | Error)[]) {
  const sent: Anthropic.MessageStreamParams[] = [];
  const sdk: AnthropicMessages = {
    messages: {
      stream: (p) => {
        sent.push(structuredClone(p));
        const r = replies[Math.min(sent.length - 1, replies.length - 1)];
        // Like the SDK, a failed call surfaces when the message is awaited.
        const heard: ((piece: string) => void)[] = [];
        return {
          on: (_, listener) => heard.push(listener),
          finalMessage: async () => {
            if (r instanceof Error) throw r;
            // In small pieces, as it is written.
            for (const b of r.content) if (b.type === 'text') for (const piece of b.text.match(/[^]{1,7}/g) ?? []) heard.forEach((h) => h(piece));
            return r;
          },
        };
      },
    },
  };
  return { client: anthropicClient(sdk), sent };
}

const lastResults = (p: Anthropic.MessageStreamParams) => p.messages.at(-1)!.content as Anthropic.ToolResultBlockParam[];

describe('showing matches as they are written', () => {
  const jdk = { ask: 'Java', match: 'direct', priority: 'required', note: '', evidence: [{ id: 'sde1-jdk17-migration', quote: 'Drove zero-downtime JDK 17 migration' }] };
  const say = (items: unknown[], extra = {}) =>
    text(JSON.stringify({ on_topic: true, layout: 'fit', lead: '', items, follow_ups: [{ question: 'What did the JDK 17 migration save?', item: '' }], ...extra }));
  const watch = async (reply: Anthropic.Message) => {
    const shown: CitedAnswer[] = [];
    const r = await answerQuestion(fake(reply).client, content, 'Fit?', [], NOW, undefined, undefined, (m) => shown.push(structuredClone(m)));
    return { shown, r };
  };
  const named = (n: number, x = {}) => ({ ...jdk, ask: `Java ${n} "}],{`, ...x }); // its own brackets and quotes don't end it

  it('gives each once it is finished and checked, then the whole answer', async () => {
    const made = named(2, { evidence: [{ id: 'sde1-jdk17-migration', quote: 'Rewrote the kernel in Rust overnight' }] });
    const { shown, r } = await watch(say([named(1), made, named(3)]));
    expect(shown.map((s) => s.direct.map((i) => i.ask.slice(0, 6)))).toEqual([['Java 1'], ['Java 1'], ['Java 1', 'Java 3']]);
    for (const s of shown) expect(s).toMatchObject({ closest: [], notMentioned: [] }); // the made-up quote never shows
    expect(r.cited!.direct).toEqual(shown.at(-1)!.direct);
  });
  it('holds back what would move later: preferred items, and closest ones until the first direct ones are in', async () => {
    const near = named(9, { match: 'closest', note: 'It is Java work.' });
    const { shown, r } = await watch(say([near, named(1), named(2, { priority: 'preferred' }), named(3), named(4)]));
    expect(shown.map((s) => [s.direct.length, s.closest.length])).toEqual([[1, 0], [1, 0], [2, 0], [3, 1]]);
    expect(r.cited!.direct.slice(0, 3)).toEqual(shown.at(-1)!.direct);
  });
  it('gives nothing early for any other answer, or one that is off topic', async () => {
    expect((await watch(say([jdk], { layout: 'answer' }))).shown).toEqual([]);
    expect((await watch(say([jdk], { on_topic: false }))).shown).toEqual([]);
  });
});

describe('answer step', () => {
  it('sends Claude the MCP instructions, the five tools as the MCP describes them, the caps and the answer format', async () => {
    const { client, sent } = fake(answer());
    await answerQuestion(client, content, 'Has Razeen used Python?', [], NOW);
    const p = sent[0];
    expect(p).toMatchObject({ model: ANSWER.model, max_tokens: ANSWER.maxTokens, cache_control: { type: 'ephemeral' }, output_config: { effort: 'high', format: { type: 'json_schema', schema: answerFormat(content, NOW) } } });
    expect(p.system).toBe(chatInstructions(content.profile.name));
    expect(p.system as string).toContain(serverInstructions(content.profile.name));
    expect(p.system as string).toContain('no rating of his fit');
    expect(p.system as string).toContain("never name a tool"); // the MCP's "use get_contact" means nothing to a visitor
    expect(p.tools!.map((t) => (t as Anthropic.Tool).name)).toEqual(Object.keys(TOOLS));
    for (const t of p.tools as Anthropic.Tool[]) expect(t.description).toBe(TOOLS[t.name as keyof typeof TOOLS].forAgents);
    expect(p.messages).toEqual([{ role: 'user', content: 'Has Razeen used Python?' }]);
  });

  it('gives tools JSON schemas from the MCP input shapes', () => {
    const byName = Object.fromEntries(chatTools().map((t) => [t.name, t.input]));
    expect(byName.get_project).toMatchObject({ type: 'object', required: ['id'], properties: { id: { type: 'string' } } });
    expect(byName.find_experience).toMatchObject({ required: ['query'], properties: { query: { minLength: 2 } } });
    expect(byName.get_profile).toMatchObject({ type: 'object', properties: {} });
    expect(byName.get_profile).not.toHaveProperty('$schema');
  });

  it('runs a tool call, returns the MCP text, then answers', async () => {
    const { client, sent } = fake(tools(['get_project', { id: 'stress-testing' }]), answer());
    const r = await answerQuestion(client, content, 'What is stress testing?', [], NOW);
    expect(r).toMatchObject({ kind: 'answer', text: 'Direct match\n\nJava\n- “Drove zero-downtime JDK 17 migration” (Software Development Engineer I, Amazon)', calls: 2, tools: ['get_project'] });
    expect(r.costUsd).toBeCloseTo(2 * callCostUsd(ANSWER.model, usage)!, 12);
    expect(r.tokens).toEqual({ input: 6000, cacheRead: 0, cacheWrite: 0, output: 400, mostOutput: 200 }); // logged with the cost
    const [result] = lastResults(sent[1]);
    expect(result).toEqual({ type: 'tool_result', tool_use_id: 'tu_0', content: toolText(toolResult(content, 'get_project', { id: 'stress-testing' }, NOW)) });
    expect(sent[1].messages[1].role).toBe('assistant');
  });

  it('tells the chat of each lookup it runs, with its input, for the wait to show', async () => {
    const { client } = fake(
      tools(['find_experience', { query: 'x' }], ['delete_everything', {}], ['get_project', { id: 'stress-testing' }], ['find_experience', { query: 'payments' }]),
      answer(),
    );
    const seen: unknown[] = [];
    await answerQuestion(client, content, 'q', [], NOW, (name, input) => seen.push([name, input]));
    expect(seen).toEqual([['get_project', { id: 'stress-testing' }], ['find_experience', { query: 'payments' }]]);
  });

  it('marks bad input, unknown tools, unknown projects and calls past the per-turn cap as errors, and keeps going', async () => {
    const six = Array.from({ length: 6 }, () => ['get_contact', {}] as [string, Record<string, unknown>]);
    const { client, sent } = fake(
      tools(['find_experience', { query: 'x' }], ['delete_everything', {}], ['get_project', { id: 'nope' }]),
      tools(...six),
      answer(),
    );
    const r = await answerQuestion(client, content, 'q', [], NOW);
    expect(r.kind).toBe('answer');
    const first = lastResults(sent[1]);
    expect(first.map((x) => x.is_error)).toEqual([true, true, true]);
    expect(first[2].content).toContain('Known ids');
    const second = lastResults(sent[2]);
    expect(second.map((x) => !!x.is_error)).toEqual([false, false, false, false, false, true]);
  });

  it('stops pulling tool output past the per-question cap', async () => {
    // As many résumés as fit under the cap, then one more: the count follows the content's size.
    const size = Buffer.byteLength(toolText(toolResult(content, 'get_resume', {}, NOW)));
    const fit = Math.floor(TOOL_OUTPUT_MAX_BYTES / size);
    const calls = Array.from({ length: fit + 1 }, () => ['get_resume', {}] as [string, Record<string, unknown>]);
    const { client, sent } = fake(tools(...calls), answer());
    await answerQuestion(client, content, 'q', [], NOW);
    expect(lastResults(sent[1]).map((x) => !!x.is_error)).toEqual([...Array(fit).fill(false), true]);
  });

  it('counts an answer as cut short once the tool output cap refuses a lookup', async () => {
    const size = Buffer.byteLength(toolText(toolResult(content, 'get_resume', {}, NOW)));
    const calls = Array.from({ length: Math.floor(TOOL_OUTPUT_MAX_BYTES / size) + 1 }, () => ['get_resume', {}] as [string, Record<string, unknown>]);
    const r = await answerQuestion(fake(tools(...calls), answer()).client, content, 'q', [], NOW);
    expect(r.cited?.cutShort).toBe(true);
  });

  it(`after ${ANSWER.maxToolRounds} tool rounds, asks for an answer with what was found, and says what it didn't check`, async () => {
    const lookups = Array.from({ length: ANSWER.maxToolRounds }, () => tools(['get_contact', {}]));
    const KAFKA = { ask: 'Kafka', match: 'none', note: '', evidence: [] };
    const { client, sent } = fake(...lookups, text(JSON.stringify({ on_topic: true, layout: 'answer', lead: '', items: [JAVA, KAFKA] })));
    const r = await answerQuestion(client, content, 'Java or Kafka?', [], NOW);
    expect(sent).toHaveLength(ANSWER.maxToolRounds + 1);
    expect(sent.at(-1)!.tool_choice).toEqual({ type: 'none' });
    expect(sent.slice(0, -1).every((p) => p.tool_choice === undefined)).toBe(true);
    expect(JSON.stringify(sent.at(-1)!.messages.at(-1))).toContain('Those were your last lookups');
    expect(r.kind).toBe('answer');
    expect(r.cited?.cutShort).toBe(true);
    expect(r.text).toContain(notChecked(['Kafka']));
    expect(r.text).not.toContain("There doesn't seem to be anything");
  });

  it('gives up if it still calls a tool on the last call', async () => {
    const { client, sent } = fake(tools(['get_contact', {}]));
    const r = await answerQuestion(client, content, 'q', [], NOW);
    expect(r.kind).toBe('incomplete');
    expect(sent).toHaveLength(ANSWER.maxToolRounds + 1);
  });

  it('says what it found nothing for is not on the site when no limit cut it short', async () => {
    const KAFKA = { ask: 'Kafka', match: 'none', note: '', evidence: [] };
    const r = await answerQuestion(fake(text(JSON.stringify({ on_topic: true, layout: 'answer', lead: '', items: [JAVA, KAFKA] }))).client, content, 'q', [], NOW);
    expect(r.cited?.cutShort).toBeUndefined();
    expect(r.text).toContain("There doesn't seem to be anything on the website about Kafka");
  });

  it('recognizes an off-topic answer and refusals', async () => {
    expect((await answerQuestion(fake(answer([], false)).client, content, 'poem', [], NOW))).toMatchObject({ kind: 'off_topic', text: OFF_TOPIC_REPLY });
    expect((await answerQuestion(fake(text('', 'refusal')).client, content, 'bad', [], NOW))).toMatchObject({ kind: 'off_topic', text: OFF_TOPIC_REPLY });
  });

  it('returns the checked answer as groups for the page and as plain text, dropping quotes that fail', async () => {
    const made = { ask: 'Product teams', match: 'direct', note: '', evidence: [{ id: 'sde2-rules-engine', quote: 'shipped features with product teams' }] };
    const r = await answerQuestion(fake(answer([JAVA, made, { ask: 'Kafka', match: 'none', note: '', evidence: [] }])).client, content, 'Fit?', [], NOW);
    expect(r).toMatchObject({ kind: 'answer', dropped: 1 });
    expect(r.cited?.direct.map((i) => i.ask)).toEqual(['Java']);
    expect(r.cited?.notMentioned).toEqual(['Product teams', 'Kafka']);
    expect(r.text).toContain('Not mentioned on the site\n- Product teams\n- Kafka');
  });

  it('treats a reply that is not JSON as an error, and one cut off or with nothing in it as incomplete', async () => {
    expect((await answerQuestion(fake(text('Yes, he has.')).client, content, 'q', [], NOW))).toMatchObject({ kind: 'error', error: 'answer not JSON' });
    expect((await answerQuestion(fake(text('{"on_topic": true, "it', 'max_tokens')).client, content, 'q', [], NOW)).kind).toBe('incomplete');
    expect((await answerQuestion(fake(answer([])).client, content, 'q', [], NOW)).kind).toBe('incomplete');
  });

  it("counts the format's ids in the worst-case bound, so it grows with the content", () => {
    const fewer = structuredClone(content);
    for (const ch of fewer.timeline.chapters) for (const r of ch.roles) r.projects = [];
    expect(answerMaxUsd(content, 'q', [], NOW)).toBeGreaterThan(answerMaxUsd(fewer, 'q', [], NOW));
    expect(answerFormat(content, NOW)).toMatchObject({ type: 'object' });
    expect(citable(content, NOW).length).toBeGreaterThan(44);
  });

  it('sends the history before the question', async () => {
    const { client, sent } = fake(answer());
    const history = [{ role: 'user' as const, content: 'Has he used Java?' }, { role: 'assistant' as const, content: 'Yes, at Amazon.' }];
    await answerQuestion(client, content, 'And Python?', history, NOW);
    expect(sent[0].messages).toEqual([...history, { role: 'user', content: 'And Python?' }]);
  });

  it('counts a failed call at its maximum, since it may have been billed', async () => {
    const { client } = fake(tools(['get_contact', {}]), new Error('socket hang up'));
    const r = await answerQuestion(client, content, 'q', [], NOW);
    expect(r.kind).toBe('error');
    expect(r.calls).toBe(2);
    expect(r.costUsd).toBeGreaterThan(callCostUsd(ANSWER.model, usage)! + callMaxUsd(1, 0));
  });
});
