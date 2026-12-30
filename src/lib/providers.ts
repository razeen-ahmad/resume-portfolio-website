// Everything the site needs to know about a company whose models it can use, in one place. The model in use is MODEL in
// chat-config.ts: change it to any model listed here and the chat, the résumé match, the spending cap and the privacy
// page follow. Run the evals before a change goes live: this makes a switch possible, not safe.
//
// To add a provider: fill in a Provider, add it to PROVIDERS, and save its key as a secret (wrangler.jsonc). The rest of
// the site never sees a provider's own format.
import Anthropic from '@anthropic-ai/sdk';
import type { Usage } from './cost.ts';

/** USD per million tokens, at list price. `longPrompt` multiplies them for a prompt over LONG_PROMPT_TOKENS (cost.ts). */
export interface Price {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  longPrompt?: number;
}

export interface Provider {
  /** The Worker secret that holds its API key. */
  key: string;
  /** Its models the site may use, with their prices. A model with no price can't be used: the cap depends on it. */
  models: Record<string, Price>;
  /** What the privacy page says of it: who gets a visitor's words, and the pages that say how it handles them. */
  privacy: { company: string; model: string; terms: string; retention: string };
  /** A client that makes one call at a time. No retries: each call is counted against the budget exactly once. */
  connect(apiKey: string): ModelClient;
}

export interface ToolSpec {
  name: string;
  description: string;
  /** JSON Schema. */
  input: Record<string, unknown>;
}
export interface ToolCall {
  id: string;
  name: string;
  input: unknown;
}
export interface ToolOutput {
  id: string;
  text: string;
  failed?: boolean;
}

export type Turn =
  | { role: 'user' | 'assistant'; text: string }
  /** The model's own reply that asked for tools, as its provider gave it (ModelReply.raw). It may hold reasoning the next call needs. */
  | { role: 'assistant'; raw: unknown }
  /** What its tools returned, one for each call, and anything to tell it after them. */
  | { role: 'tools'; outputs: ToolOutput[]; note?: string };

export interface ModelCall {
  model: string;
  system: string;
  turns: Turn[];
  tools?: ToolSpec[];
  /** The model must answer now: it sees the tools but can't call them. */
  noMoreTools?: boolean;
  /** JSON Schema the answer is held to. */
  format: Record<string, unknown>;
  /** Thinking included. */
  maxTokens: number;
  effort: 'low' | 'medium' | 'high';
  /** The next call resends this one's prompt, so keep it cached if the provider needs telling. */
  resent?: boolean;
  signal?: AbortSignal;
}

export interface ModelReply {
  /** "cut": it reached maxTokens. */
  stopped: 'answer' | 'tools' | 'refused' | 'cut';
  text: string;
  toolCalls: ToolCall[];
  /** Cached tokens are not also in input_tokens: a provider that counts them there takes them out first. */
  usage: Usage;
  raw: unknown;
}

/** One call to a model. The loop, its limits and the budget are the caller's (assistant.ts). Throws when the call fails. */
export interface ModelClient {
  call(c: ModelCall): Promise<ModelReply>;
}

/** The one SDK method used, so tests can pass a fake. */
export interface AnthropicMessages {
  messages: {
    stream(params: Anthropic.MessageStreamParams, options?: { signal?: AbortSignal }): { finalMessage(): PromiseLike<Anthropic.Message> };
  };
}

const anthropicTurn = (t: Turn): Anthropic.MessageParam => {
  if (t.role === 'tools') {
    const results = t.outputs.map((o): Anthropic.ContentBlockParam => ({ type: 'tool_result', tool_use_id: o.id, content: o.text, ...(o.failed ? { is_error: true } : {}) }));
    return { role: 'user', content: t.note ? [...results, { type: 'text', text: t.note }] : results };
  }
  return 'raw' in t ? { role: 'assistant', content: t.raw as Anthropic.ContentBlockParam[] } : { role: t.role, content: t.text };
};

const ANTHROPIC_STOPS: Partial<Record<string, ModelReply['stopped']>> = { tool_use: 'tools', refusal: 'refused', max_tokens: 'cut' };

export const anthropicClient = (sdk: AnthropicMessages): ModelClient => ({
  async call(c) {
    const res = await sdk.messages
      .stream({
        model: c.model,
        max_tokens: c.maxTokens,
        // Kept for 5 minutes, and read at a twentieth of the input price. No raw text is stored: the privacy page's 30
        // days still holds (checked 2026-12-10).
        ...(c.resent ? { cache_control: { type: 'ephemeral' as const } } : {}),
        system: c.system,
        ...(c.tools ? { tools: c.tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.input as Anthropic.Tool.InputSchema })) } : {}),
        messages: c.turns.map(anthropicTurn),
        output_config: { effort: c.effort, format: { type: 'json_schema', schema: c.format } },
        ...(c.noMoreTools ? { tool_choice: { type: 'none' as const } } : {}),
      }, { signal: c.signal })
      .finalMessage();
    return {
      stopped: ANTHROPIC_STOPS[res.stop_reason ?? ''] ?? 'answer',
      text: res.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join(''),
      toolCalls: res.content.flatMap((b) => (b.type === 'tool_use' ? [{ id: b.id, name: b.name, input: b.input }] : [])),
      usage: res.usage,
      raw: res.content,
    };
  },
});

export const PROVIDERS = {
  anthropic: {
    key: 'ANTHROPIC_API_KEY',
    // List prices for prompts up to 100,000 tokens (checked 2026-12-07). Cache writes are the 5-minute rate. Opus 5.5 and
    // Sonnet 5.5 have no long-prompt tier: their whole context window is at these rates (checked 2026-12-10), so the
    // chat's worst-case bound holds at any prompt size.
    models: {
      'claude-opus-5-5': { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 },
      'claude-sonnet-5-5': { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5 },
      'claude-haiku-5-5': { input: 0.1, output: 0.5, cacheRead: 0.01, cacheWrite: 0.125, longPrompt: 5 },
    },
    privacy: {
      company: 'Anthropic',
      model: 'Claude',
      terms: 'https://www.anthropic.com/legal/commercial-terms',
      retention: 'https://privacy.claude.com/en/articles/7996866-how-long-do-you-store-my-organization-s-data',
    },
    // Calls stream, so the timeout is the wait for a reply to start, not its writing: an answer within the output cap
    // isn't cut off for taking long.
    connect: (apiKey) => anthropicClient(new Anthropic({ apiKey, maxRetries: 0, timeout: 45_000 })),
  },
} as const satisfies Record<string, Provider>;

type Known = (typeof PROVIDERS)[keyof typeof PROVIDERS];
/** Every model the site can use, so a misspelled one fails the type check. */
export type ModelName = { [K in keyof typeof PROVIDERS]: keyof (typeof PROVIDERS)[K]['models'] }[keyof typeof PROVIDERS];
/** The Worker's API keys, each under its provider's `key`. */
export type ModelKeys = Partial<Record<Known['key'], string>>;

const all: (Provider & { key: Known['key'] })[] = Object.values(PROVIDERS);
export const PRICES: Record<string, Price> = Object.assign({}, ...all.map((p) => p.models));

export function providerOf(model: string) {
  const p = all.find((x) => Object.hasOwn(x.models, model));
  if (!p) throw new Error(`no provider for ${model} in src/lib/providers.ts`);
  return p;
}

/** Null without the provider's key. */
export function connect(model: string, keys: ModelKeys): ModelClient | null {
  const p = providerOf(model);
  const key = keys[p.key];
  return key ? p.connect(key) : null;
}
