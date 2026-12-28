// Asks Claude a question with the site's live MCP server attached, through the Messages API MCP
// connector (Anthropic's servers call the tools); the API-billed way to run the eval. The
// subscription way is in claude-code.ts. Both return the same Answer. With --chat, the subscription
// way gives Claude the chat's instructions and answer format instead (run.ts).
import type { Gaps } from '../src/lib/cited-answer.ts';
import type { GateResult, Scores } from '../src/lib/gate.ts';
import type Anthropic from '@anthropic-ai/sdk';
import { addUsage, NO_USAGE, type Usage } from '../src/lib/cost.ts';

export type Effort = 'low' | 'medium' | 'high' | 'xhigh' | 'max';

export interface ToolCall {
  name: string;
  input: unknown;
  isError: boolean | null;
  /** Which model turn made the call, when the backend says (the subscription's events do). */
  round?: number;
}

/**
 * For a chat answer: its layout ("fixed" for one of the site's fixed replies), the quotes given and those its checks
 * dropped, what became of its lead, and the kind of message Jev's check found.
 */
export interface ChatDetails {
  layout: string;
  quoted: number;
  dropped: number;
  lead: 'shown' | 'dropped' | 'none';
  /** Characters past the chat's limit, cut as the page cuts a paste. */
  cut?: number;
  gate: { kind: GateResult['verdict']; scores?: Scores; error?: string };
  /** The follow-ups: how many the model wrote, and those shown after code's checks and Jev's, as on the site. */
  followUps?: { written: number; shown: string[]; error?: string };
  /** What the model called missing, as code sorted it (cited-answer.ts). */
  gaps?: Gaps;
}

export interface Answer {
  text: string;
  toolCalls: ToolCall[];
  model: string;
  stopReason: string | null;
  usage: Usage;
  latencyMs: number;
  /** Set when the backend reports cost itself; otherwise it is worked out from usage. */
  costUsd?: number;
  /** Everything Claude returned (thinking, tool calls, tool results, text), for the trace. */
  trace: unknown[];
  /** The JSON answer, when one was asked for with a schema (the chat's format). */
  structured?: unknown;
  chat?: ChatDetails;
}

/** The same minimal setup on every backend: a plain assistant with the site's tools, nothing else. */
export const ASSISTANT_SYSTEM_PROMPT = 'You are a helpful assistant.';

export interface AskOptions {
  model: string;
  mcpUrl: string;
  effort: Effort;
  maxTokens: number;
  /** Hard ceiling for the whole answer, retries included. */
  timeoutMs: number;
}

const SERVER = 'razeenahmad';
const MAX_RESUMES = 5;

export async function askWithMcp(client: Anthropic, prompt: string, o: AskOptions): Promise<Answer> {
  const messages: Anthropic.Beta.BetaMessageParam[] = [{ role: 'user', content: prompt }];
  const content: Anthropic.Beta.BetaContentBlock[] = [];
  const signal = AbortSignal.timeout(o.timeoutMs);
  let usage = NO_USAGE;
  let latencyMs = 0;
  let requests = 0;
  let response: Anthropic.Beta.BetaMessage;
  do {
    const started = performance.now();
    response = await client.beta.messages.create(
      {
        model: o.model,
        max_tokens: o.maxTokens,
        system: ASSISTANT_SYSTEM_PROMPT,
        betas: ['mcp-client-2025-11-20'],
        mcp_servers: [{ type: 'url', url: o.mcpUrl, name: SERVER }],
        tools: [{ type: 'mcp_toolset', mcp_server_name: SERVER }],
        thinking: { type: 'adaptive', display: 'summarized' },
        output_config: { effort: o.effort },
        messages,
      },
      { signal },
    );
    latencyMs += performance.now() - started;
    requests++;
    usage = addUsage(usage, response.usage);
    content.push(...response.content);
    // A paused server-side tool loop resumes when the paused turn is sent back unchanged.
    messages.push({ role: 'assistant', content: response.content as Anthropic.Beta.BetaContentBlockParam[] });
  } while (response.stop_reason === 'pause_turn' && requests <= MAX_RESUMES);

  return {
    text: finalText(content),
    toolCalls: toolCalls(content),
    model: response.model,
    stopReason: response.stop_reason,
    usage,
    latencyMs: Math.round(latencyMs),
    trace: content,
  };
}

/** The text after the last tool result: the answer, not any narration before the tools ran. */
export function finalText(content: Anthropic.Beta.BetaContentBlock[]): string {
  const lastTool = content.findLastIndex((b) => b.type === 'mcp_tool_result' || b.type === 'mcp_tool_use');
  return content
    .slice(lastTool + 1)
    .flatMap((b) => (b.type === 'text' ? [b.text] : []))
    .join('')
    .trim();
}

export function toolCalls(content: Anthropic.Beta.BetaContentBlock[]): ToolCall[] {
  const results = new Map(content.flatMap((b) => (b.type === 'mcp_tool_result' ? [[b.tool_use_id, b.is_error] as const] : [])));
  return content.flatMap((b) => (b.type === 'mcp_tool_use' ? [{ name: b.name, input: b.input, isError: results.get(b.id) ?? null }] : []));
}
