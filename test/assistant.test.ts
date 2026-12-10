// The answer step: Claude with the MCP's tools, run in-process, within the caps.
import { describe, it, expect } from 'vitest';
import type Anthropic from '@anthropic-ai/sdk';
import { answerQuestion, callMaxUsd, chatInstructions, chatTools, TOOL_OUTPUT_MAX_BYTES, type MessagesClient } from '../src/lib/assistant.ts';
import { ANSWER, EMAIL, OFF_TOPIC_REPLY } from '../src/lib/chat-config.ts';
import { content } from '../src/lib/content.ts';
import { callCostUsd } from '../src/lib/cost.ts';
import { toolResult, toolText } from '../src/lib/tool-results.ts';
import { serverInstructions, TOOLS } from '../src/lib/tools.ts';

const NOW = new Date('2026-12-07T12:00:00Z');
const usage = { input_tokens: 3000, output_tokens: 200 };

const message = (stop_reason: Anthropic.StopReason, blocks: unknown[]) =>
  ({ id: 'msg', type: 'message', role: 'assistant', model: ANSWER.model, stop_reason, stop_sequence: null, usage, content: blocks }) as unknown as Anthropic.Message;
const text = (t: string, stop: Anthropic.StopReason = 'end_turn') => message(stop, [{ type: 'text', text: t, citations: null }]);
const tools = (...calls: [string, Record<string, unknown>][]) =>
  message('tool_use', calls.map(([name, input], i) => ({ type: 'tool_use', id: `tu_${i}`, name, input, caller: { type: 'direct' } })));

/** A fake client that replies from a script, and records what it was sent. */
function fake(...replies: (Anthropic.Message | Error)[]) {
  const sent: Anthropic.MessageCreateParamsNonStreaming[] = [];
  const client: MessagesClient = {
    messages: {
      create: async (p) => {
        sent.push(structuredClone(p));
        const r = replies[Math.min(sent.length - 1, replies.length - 1)];
        if (r instanceof Error) throw r;
        return r;
      },
    },
  };
  return { client, sent };
}

const lastResults = (p: Anthropic.MessageCreateParamsNonStreaming) => p.messages.at(-1)!.content as Anthropic.ToolResultBlockParam[];

describe('answer step', () => {
  it('sends Claude the MCP instructions, the five tools as the MCP describes them, and the caps', async () => {
    const { client, sent } = fake(text('Yes.'));
    await answerQuestion(client, content, 'Has Razeen used Python?', [], NOW);
    const p = sent[0];
    expect(p).toMatchObject({ model: 'claude-sonnet-5-5', max_tokens: 2000, output_config: { effort: 'medium' } });
    expect(p.system).toBe(chatInstructions(content.profile.name));
    expect(p.system as string).toContain(serverInstructions(content.profile.name));
    expect(p.system as string).toContain(OFF_TOPIC_REPLY);
    expect(p.system as string).toContain(`give his email address instead: ${EMAIL}`); // never "use get_contact" to a visitor
    expect(p.tools!.map((t) => (t as Anthropic.Tool).name)).toEqual(Object.keys(TOOLS));
    for (const t of p.tools as Anthropic.Tool[]) expect(t.description).toBe(TOOLS[t.name as keyof typeof TOOLS].forAgents);
    expect(p.messages).toEqual([{ role: 'user', content: 'Has Razeen used Python?' }]);
  });

  it('gives tools JSON schemas from the MCP input shapes', () => {
    const byName = Object.fromEntries(chatTools().map((t) => [t.name, t.input_schema]));
    expect(byName.get_project).toMatchObject({ type: 'object', required: ['id'], properties: { id: { type: 'string' } } });
    expect(byName.find_experience).toMatchObject({ required: ['query'], properties: { query: { minLength: 2 } } });
    expect(byName.get_profile).toMatchObject({ type: 'object', properties: {} });
    expect(byName.get_profile).not.toHaveProperty('$schema');
  });

  it('runs a tool call, returns the MCP text, then answers', async () => {
    const { client, sent } = fake(tools(['get_project', { id: 'stress-testing' }]), text('He built stress testing.'));
    const r = await answerQuestion(client, content, 'What is stress testing?', [], NOW);
    expect(r).toMatchObject({ kind: 'answer', text: 'He built stress testing.', calls: 2, tools: ['get_project'] });
    expect(r.costUsd).toBeCloseTo(2 * callCostUsd(ANSWER.model, usage)!, 12);
    const [result] = lastResults(sent[1]);
    expect(result).toEqual({ type: 'tool_result', tool_use_id: 'tu_0', content: toolText(toolResult(content, 'get_project', { id: 'stress-testing' }, NOW)) });
    expect(sent[1].messages[1].role).toBe('assistant');
  });

  it('marks bad input, unknown tools, unknown projects and calls past the per-turn cap as errors, and keeps going', async () => {
    const six = Array.from({ length: 6 }, () => ['get_contact', {}] as [string, Record<string, unknown>]);
    const { client, sent } = fake(
      tools(['find_experience', { query: 'x' }], ['delete_everything', {}], ['get_project', { id: 'nope' }]),
      tools(...six),
      text('Done.'),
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
    const { client, sent } = fake(tools(...calls), text('Ok.'));
    await answerQuestion(client, content, 'q', [], NOW);
    expect(lastResults(sent[1]).map((x) => !!x.is_error)).toEqual([...Array(fit).fill(false), true]);
  });

  it(`stops after ${ANSWER.maxToolRounds} tool rounds`, async () => {
    const { client, sent } = fake(tools(['get_contact', {}]));
    const r = await answerQuestion(client, content, 'q', [], NOW);
    expect(r.kind).toBe('incomplete');
    expect(sent).toHaveLength(ANSWER.maxToolRounds + 1);
  });

  it('recognizes the off-topic reply and refusals', async () => {
    expect((await answerQuestion(fake(text(`  ${OFF_TOPIC_REPLY}\n`)).client, content, 'poem', [], NOW)).kind).toBe('off_topic');
    expect((await answerQuestion(fake(text('', 'refusal')).client, content, 'bad', [], NOW))).toMatchObject({ kind: 'off_topic', text: OFF_TOPIC_REPLY });
  });

  it('returns plain text even when the model writes markdown', async () => {
    const r = await answerQuestion(fake(text('**Where he matches**\n\n* Java')).client, content, 'Fit?', [], NOW);
    expect(r).toMatchObject({ kind: 'answer', text: 'Where he matches\n\n- Java' });
  });

  it('sends the history before the question', async () => {
    const { client, sent } = fake(text('Yes.'));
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
