// The chat's answer step: Claude (the model in chat-config.ts) with the MCP's five tools, run in-process. It sees the same tool
// descriptions (tools.ts), the same instructions and the same tool output (tool-results.ts) as an AI
// assistant connected to /mcp, so the chat is a proxy for the MCP. Opinionated guidance comes later.
import type Anthropic from '@anthropic-ai/sdk';
import { z } from 'zod';
import { ANSWER, EMAIL, OFF_TOPIC_REPLY } from './chat-config.ts';
import type { ChatMessage } from './chat-request.ts';
import { callCostUsd, type Usage } from './cost.ts';
import { plainText } from './plain-text.ts';
import type { Content } from './schema.ts';
import { toolInputSchema, toolResult, toolText } from './tool-results.ts';
import { serverInstructions, TOOLS, type ToolName } from './tools.ts';

/** Tool output one question may pull in, in bytes. Every tool once plus five searches is about 40,000. */
export const TOOL_OUTPUT_MAX_BYTES = 50_000;

/**
 * Tokens the bound below can't see in the text: the API's own tool-use prompt, message framing, and
 * the short error results this module writes. Generous on purpose.
 */
export const OVERHEAD_TOKENS = 4000;

export const chatInstructions = (name: string) =>
  [
    serverInstructions(name),
    '',
    `You answer visitors on ${name}'s website. Answer only questions about his career: his work history, skills, ` +
      'projects, education, fit for a role (a pasted job posting counts), or how to contact him. Use the tools for every fact. ' +
      'For anything else, reply with exactly this and nothing more:',
    OFF_TOPIC_REPLY,
    '',
    'Write plain text: short paragraphs and "-" for bullets. No markdown: no headings, bold, tables or link syntax.',
    // The MCP's instructions say "point to get_contact", which an AI assistant follows; a visitor can't.
    "Visitors can't see your tools: never name a tool or describe how you looked something up. Where the " +
      `instructions above say to point to get_contact, give his email address instead: ${EMAIL}.`,
  ].join('\n');

export function chatTools(): Anthropic.Tool[] {
  return (Object.keys(TOOLS) as ToolName[]).map((name) => {
    const { $schema: _omit, ...schema } = z.toJSONSchema(toolInputSchema(name));
    return { name, description: TOOLS[name].forAgents, input_schema: schema as Anthropic.Tool.InputSchema };
  });
}

/** The one SDK method the loop uses, so tests can pass a fake. */
export interface MessagesClient {
  messages: { create(params: Anthropic.MessageCreateParamsNonStreaming): PromiseLike<Anthropic.Message> };
}

const bytes = (s: string) => new TextEncoder().encode(s).length;

function priced(u: Usage): number {
  const usd = callCostUsd(ANSWER.model, u);
  if (usd === null) throw new Error(`no price for ${ANSWER.model} in src/lib/cost.ts`);
  return usd;
}

// The prompt's own size, in bytes: the instructions, the tool definitions, the history and the question.
const promptBytes = (name: string, question: string, history: ChatMessage[]) =>
  bytes(chatInstructions(name)) + bytes(JSON.stringify(chatTools())) + bytes(question) + history.reduce((n, m) => n + bytes(m.content), 0);

/**
 * Most the `call`th Claude call (from 0) can cost. A token is at least one byte of UTF-8, so bytes bound
 * tokens. Each call's input is the prompt, plus tool output (capped) and every earlier call's output
 * (capped by max_tokens) once tools have run.
 */
export function callMaxUsd(call: number, prompt: number): number {
  const input = OVERHEAD_TOKENS + prompt + (call > 0 ? TOOL_OUTPUT_MAX_BYTES : 0) + call * ANSWER.maxTokens;
  return priced({ input_tokens: input, output_tokens: ANSWER.maxTokens });
}

/** Most answering a question can cost, from the caps: one call per tool round plus the final answer. */
export function answerMaxUsd(name: string, question: string, history: ChatMessage[]): number {
  const prompt = promptBytes(name, question, history);
  let usd = 0;
  for (let call = 0; call <= ANSWER.maxToolRounds; call++) usd += callMaxUsd(call, prompt);
  return usd;
}

export interface AnswerResult {
  /** "incomplete": the limits ran out before an answer; "error": a call failed. */
  kind: 'answer' | 'off_topic' | 'incomplete' | 'error';
  text: string;
  /** What the calls cost. A failed call counts at its maximum, since it may have been billed. */
  costUsd: number;
  calls: number;
  tools: string[];
  error?: string;
}

export async function answerQuestion(
  client: MessagesClient,
  c: Content,
  question: string,
  history: ChatMessage[],
  now: Date,
): Promise<AnswerResult> {
  const system = chatInstructions(c.profile.name);
  const tools = chatTools();
  const prompt = promptBytes(c.profile.name, question, history);
  const messages: Anthropic.MessageParam[] = [...history.map((m) => ({ role: m.role, content: m.content })), { role: 'user', content: question }];
  let costUsd = 0;
  let toolBytes = 0;
  const used: string[] = [];
  const done = (kind: AnswerResult['kind'], text: string, calls: number, error?: string): AnswerResult => ({
    kind, text, costUsd, calls, tools: used, ...(error ? { error } : {}),
  });

  // Runs one tool call. Every call gets a result, even one over a limit, as the API requires.
  const run = (block: Anthropic.ToolUseBlock, index: number): Anthropic.ToolResultBlockParam => {
    const fail = (content: string): Anthropic.ToolResultBlockParam => ({ type: 'tool_result', tool_use_id: block.id, content, is_error: true });
    if (index >= ANSWER.maxToolsPerRound) return fail(`At most ${ANSWER.maxToolsPerRound} tool calls at a time.`);
    if (!Object.hasOwn(TOOLS, block.name)) return fail(`No tool named "${block.name}".`);
    const name = block.name as ToolName;
    const input = toolInputSchema(name).safeParse(block.input);
    if (!input.success) return fail(`Invalid input for ${name}: ${z.prettifyError(input.error)}`);
    const r = toolResult(c, name, input.data, now);
    const text = toolText(r);
    if (toolBytes + bytes(text) > TOOL_OUTPUT_MAX_BYTES) return fail('This question has used its share of tool output. Answer with the results you already have.');
    toolBytes += bytes(text);
    used.push(name);
    return { type: 'tool_result', tool_use_id: block.id, content: text, ...('error' in r ? { is_error: true } : {}) };
  };

  for (let call = 0; call <= ANSWER.maxToolRounds; call++) {
    let res: Anthropic.Message;
    try {
      res = await client.messages.create({
        model: ANSWER.model,
        max_tokens: ANSWER.maxTokens,
        system,
        tools,
        messages,
        output_config: { effort: ANSWER.effort },
      });
    } catch (e) {
      costUsd += callMaxUsd(call, prompt);
      return done('error', '', call + 1, errorName(e));
    }
    costUsd += priced(res.usage);

    if (res.stop_reason === 'tool_use') {
      if (call === ANSWER.maxToolRounds) return done('incomplete', '', call + 1);
      messages.push({ role: 'assistant', content: res.content });
      const calls = res.content.filter((b): b is Anthropic.ToolUseBlock => b.type === 'tool_use');
      messages.push({ role: 'user', content: calls.map(run) });
      continue;
    }

    const text = plainText(
      res.content
        .filter((b): b is Anthropic.TextBlock => b.type === 'text')
        .map((b) => b.text)
        .join(''),
    );
    if (res.stop_reason === 'refusal' || text === OFF_TOPIC_REPLY) return done('off_topic', OFF_TOPIC_REPLY, call + 1);
    if (!text) return done('incomplete', '', call + 1);
    return done('answer', res.stop_reason === 'max_tokens' ? `${text} …` : text, call + 1);
  }
  return done('incomplete', '', ANSWER.maxToolRounds + 1); // not reached: the last round returns above
}

// For logs: the kind of failure and its HTTP status, never a message that could echo the question.
function errorName(e: unknown): string {
  if (e && typeof e === 'object') {
    const status = 'status' in e && typeof e.status === 'number' ? ` ${e.status}` : '';
    return `${e.constructor?.name ?? 'Error'}${status}`;
  }
  return 'Error';
}
