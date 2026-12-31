// Answers as the site's chat on a subscription, through headless Claude Code, or Codex for an OpenAI model (codex.ts): the chat's instructions,
// answer format, model, effort and cap on what one call writes, this checkout's tools over a local MCP (local-mcp.ts), then
// the chat's own checks and layout. What only the chat's own code on the API has: its lookup limits (5 rounds of 5, which the eval's report
// counts instead), its cap on tool output, and prompt caching. Used by the eval (--chat) and by
// `npm run preview:subscription`.
import { answerFormat, chatInstructions, type AnswerResult, type OnTool } from '../src/lib/assistant.ts';
import { ANSWER } from '../src/lib/chat-config.ts';
import type { ChatMessage } from '../src/lib/chat-request.ts';
import { finishAnswer, type ModelAnswer } from '../src/lib/cited-answer.ts';
import { PROVIDERS, providerOf } from '../src/lib/providers.ts';
import type { Content } from '../src/lib/schema.ts';
import type { Answer, AskOptions } from './answer.ts';
import { ANSWER_TOOL, askWithClaudeCode } from './claude-code.ts';
import { askWithCodex } from './codex.ts';
import { serveMcp } from './local-mcp.ts';

/** Claude Code takes one prompt, not a message history, so earlier turns come first as a transcript. */
export function chatPrompt(question: string, history: ChatMessage[]): string {
  if (!history.length) return question;
  const turns = history.map((m) => `${m.role === 'user' ? 'Visitor' : 'You'}: ${m.content}`).join('\n\n');
  return `Earlier in this conversation:\n\n${turns}\n\nThe visitor now asks:\n\n${question}`;
}

export const isOpenAI = (model: string) => providerOf(model) === PROVIDERS.openai;

/** `signal` stops Claude Code or Codex, as a visitor leaving stops the chat's answer. */
export async function askAsChat(c: Content, question: string, history: ChatMessage[], o: Omit<AskOptions, 'mcpUrl'>, now = new Date(), onTool?: OnTool, signal?: AbortSignal) {
  const mcp = await serveMcp(c, now);
  // Each provider's models run on its own subscription: Claude Code for Anthropic's, Codex for OpenAI's.
  const ask = isOpenAI(o.model) ? askWithCodex : askWithClaudeCode;
  const answer = await ask(chatPrompt(question, history), { ...o, mcpUrl: mcp.url }, {
    system: chatInstructions(c.profile.name, o.model),
    schema: answerFormat(c, now),
    maxTokens: ANSWER.maxTokens,
    onTool,
    signal,
  }).finally(mcp.close);
  if (answer.structured === undefined) throw new Error('no structured answer');
  const given = answer.structured as ModelAnswer;
  return { answer, given, finished: finishAnswer(c, given, now, question) };
}

/** The same result the chat's own code returns, for the local Worker. Claude Code doesn't say what one call wrote. */
export function asChatResult(a: Answer, f: ReturnType<typeof finishAnswer>): AnswerResult {
  const lookups = a.toolCalls.filter((t) => t.name !== ANSWER_TOOL);
  const rounds = lookups.reduce((n, t) => Math.max(n, (t.round ?? -1) + 1), 0);
  const result: AnswerResult = {
    kind: f.kind,
    text: f.text,
    costUsd: a.costUsd ?? 0,
    tokens: {
      input: a.usage.input_tokens,
      cacheRead: a.usage.cache_read_input_tokens ?? 0,
      cacheWrite: a.usage.cache_creation_input_tokens ?? 0,
      output: a.usage.output_tokens,
      mostOutput: 0,
    },
    calls: rounds + 1,
    tools: lookups.map((t) => t.name),
  };
  return f.kind === 'answer' ? { ...result, cited: f.cited, dropped: f.dropped, leadDropped: f.leadDropped } : result;
}
