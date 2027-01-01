// Everything the site needs to know about a company whose models it can use, in one place. The model in use is MODEL in
// chat-config.ts: change it to any model listed here and the chat, the résumé match, the spending cap and the privacy
// page follow. Run the evals before a change goes live: this makes a switch possible, not safe.
//
// To add a provider: fill in a Provider, add it to PROVIDERS, and save its key as a secret (wrangler.jsonc). The rest of
// the site never sees a provider's own format.
import Anthropic from '@anthropic-ai/sdk';
import { readEvents } from './chat-stream.ts';
import type { Usage } from './cost.ts';

/** USD per million tokens, at list price. `longPrompt`: for a call whose prompt is over that many tokens, what its rates are multiplied by. */
export interface Price {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  longPrompt?: { over: number; input: number; output: number };
}

export interface Provider {
  /** Added after the chat's own instructions, for what this provider's models read differently. Leave it out unless an eval shows the need. */
  instructions?: string;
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
  /** Told each piece of the reply's text as it's written. */
  onText?: (piece: string) => void;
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
    stream(params: Anthropic.MessageStreamParams, options?: { signal?: AbortSignal }): {
      on(event: 'text', listener: (piece: string) => void): unknown;
      finalMessage(): PromiseLike<Anthropic.Message>;
    };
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
    const stream = sdk.messages.stream(
      {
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
      },
      { signal: c.signal },
    );
    if (c.onText) stream.on('text', c.onText);
    const res = await stream.finalMessage();
    return {
      stopped: ANTHROPIC_STOPS[res.stop_reason ?? ''] ?? 'answer',
      text: res.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join(''),
      toolCalls: res.content.flatMap((b) => (b.type === 'tool_use' ? [{ id: b.id, name: b.name, input: b.input }] : [])),
      usage: res.usage,
      raw: res.content,
    };
  },
});

// OpenAI, over its Responses API (docs read 2026-12-30: developers.openai.com/api/docs). One request, so no SDK.
export const OPENAI_URL = 'https://api.openai.com/v1/responses';

/** The parts of a finished response used here. */
interface OpenAIResponse {
  status: string;
  incomplete_details?: { reason?: string } | null;
  output: { type: string; call_id?: string; name?: string; arguments?: string; content?: { type: string; text?: string }[] }[];
  usage: { input_tokens: number; output_tokens: number; input_tokens_details?: { cached_tokens?: number; cache_write_tokens?: number } };
}

/** Holds no message from OpenAI, which could echo the question into the logs. */
export class OpenAIError extends Error {
  readonly status?: number;
  constructor(status?: number) {
    super('OpenAI call failed');
    this.status = status;
  }
}

const openaiItems = (t: Turn): unknown[] => {
  if (t.role === 'tools') {
    // It has no field for a failed call: the text says what went wrong.
    const outputs = t.outputs.map((o) => ({ type: 'function_call_output', call_id: o.id, output: o.text }));
    return t.note ? [...outputs, { role: 'developer', content: t.note }] : outputs;
  }
  return 'raw' in t ? (t.raw as unknown[]) : [{ role: t.role, content: t.text }];
};

const parsed = (json: string | undefined): unknown => {
  try {
    return JSON.parse(json ?? '');
  } catch {
    return undefined; // the caller tells the model its input was invalid
  }
};

export const openaiClient = (apiKey: string, fetchFn: typeof fetch = (input, init) => fetch(input, init), startMs = 45_000): ModelClient => ({
  async call(c) {
    // Like Anthropic's: the time limit is the wait for a reply to start.
    const slow = new AbortController();
    const timer = setTimeout(() => slow.abort(), startMs);
    let res: Response;
    try {
      res = await fetchFn(OPENAI_URL, {
        method: 'POST',
        headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' },
        signal: c.signal ? AbortSignal.any([c.signal, slow.signal]) : slow.signal,
        body: JSON.stringify({
          model: c.model,
          service_tier: 'default', // Keep the site's requests at the standard rates used by its budget.
          // A first developer message, not `instructions`: newer models put those last, where they are never cached.
          input: [{ role: 'developer', content: c.system }, ...c.turns.flatMap(openaiItems)],
          ...(c.tools ? { tools: c.tools.map((t) => ({ type: 'function', name: t.name, description: t.description, parameters: t.input, strict: true })) } : {}),
          ...(c.noMoreTools ? { tool_choice: 'none' } : {}),
          text: { format: { type: 'json_schema', name: 'answer', schema: c.format, strict: true } },
          reasoning: { effort: c.effort },
          max_output_tokens: c.maxTokens,
          // OpenAI keeps no copy to continue from; its reasoning comes back encrypted, in `raw`. Caching needs no asking.
          store: false,
          stream: true,
        }),
      });
    } finally {
      clearTimeout(timer);
    }
    if (!res.ok || !res.body) throw new OpenAIError(res.status);
    let done: OpenAIResponse | undefined;
    await readEvents(res.body, (e) => {
      const { type, response, delta } = e as { type?: string; response?: OpenAIResponse; delta?: string };
      if (type === 'response.output_text.delta' && delta) c.onText?.(delta);
      if (type === 'response.completed' || type === 'response.incomplete') done = response;
    });
    if (!done) throw new OpenAIError(); // it failed, or the stream broke off
    const said = done.output.flatMap((o) => (o.type === 'message' ? (o.content ?? []) : []));
    const toolCalls = done.output.flatMap((o) => (o.type === 'function_call' ? [{ id: o.call_id!, name: o.name!, input: parsed(o.arguments) }] : []));
    const refused = said.some((p) => p.type === 'refusal') || done.incomplete_details?.reason === 'content_filter';
    const read = done.usage.input_tokens_details?.cached_tokens ?? 0;
    const written = done.usage.input_tokens_details?.cache_write_tokens ?? 0;
    return {
      stopped: refused ? 'refused' : done.status === 'incomplete' ? 'cut' : toolCalls.length ? 'tools' : 'answer',
      text: said.flatMap((p) => (p.type === 'output_text' ? [p.text ?? ''] : [])).join(''),
      toolCalls,
      // Its input_tokens counts both kinds of cached token too.
      usage: { input_tokens: done.usage.input_tokens - read - written, cache_read_input_tokens: read, cache_creation_input_tokens: written, output_tokens: done.usage.output_tokens },
      raw: done.output,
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
      'claude-haiku-5-5': { input: 0.1, output: 0.5, cacheRead: 0.01, cacheWrite: 0.125, longPrompt: { over: 100_000, input: 5, output: 5 } },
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
  openai: {
    key: 'OPENAI_API_KEY',
    // Standard list prices (checked 2026-12-30). Cache writes are the default 30-minute rate, charged without asking.
    models: {
      'gpt-6.3-astra': { input: 8, output: 40, cacheRead: 0.4, cacheWrite: 10, longPrompt: { over: 272_000, input: 2, output: 1.5 } },
      'gpt-6.2-sol': { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5, longPrompt: { over: 272_000, input: 2, output: 1.5 } },
      'gpt-6.1-terra': { input: 1, output: 5, cacheRead: 0.05, cacheWrite: 1.25, longPrompt: { over: 272_000, input: 2, output: 1.5 } },
      'gpt-6-luna': { input: 0.1, output: 0.5, cacheRead: 0.01, cacheWrite: 0.125, longPrompt: { over: 272_000, input: 2, output: 1.5 } },
    },
    privacy: {
      company: 'OpenAI',
      model: 'GPT',
      terms: 'https://openai.com/policies/services-agreement/',
      retention: 'https://developers.openai.com/api/docs/guides/your-data',
    },
    // On plain questions it filed work he did as closest (evals: 1 of 8 passed, Claude 4 of 4) and left the agent builder
    // out of his agents (0 of 8, Claude 3 of 4). On postings, GPT-6.2 Sol takes "an item for each" at its word: about 53 items a posting, where Claude groups them into about 19
    // (20 postings, 2026-12-30). Not for Claude: the same rule made its answers slightly worse.
    instructions: [
      'For technical leadership or influence, lead with the contested rules-platform decision. Quote how he ' +
        'tested and scored the options to resolve the disagreement among senior engineers and, when relevant, ' +
        'how he led the detailed design. In an answer organized by role, apply this to the leadership item only.',
      '',
      'For a question (the "answer" layout):',
      '- When the site shows he did what it asks about, the item is direct and the lead says yes plainly. What the site ' +
        "doesn't say about how he did it doesn't make the item closest, and isn't an item unless the question asks for it. " +
        'A personal project is his own work: what the site says he shipped there, he designed and built.',
      '- When it asks what he has built or shipped, give each system its own item, including one that his other systems ' +
        'were built with.',
      '- For an overview of personal projects, start with the résumé quote that describes the production chat ' +
        'and MCP server together and what they do. Put implementation details after that overview.',
      '',
      'For the "fit" layout, including a short question about a role, use these grouping and quoting rules:',
      '- Lead with the direct match most specific to the role’s critical work, then show the strongest evidence ' +
        'of the scale and responsibility required. Give a field or payment method priority only when central to ' +
        'the work. A team’s stated responsibilities count even when prior industry experience is optional. ' +
        'An older example can lead.',
      '- In core_work, use both quotes for distinct systems when possible. For software roles, pair a system he ' +
        'built that people use with a tool he built to create such systems, quoting a measured result for each. ' +
        'Save a project that uniquely proves a specific skill for that skill instead of repeating it here. ' +
        'Readers only see a note and links for closest matches.',
      '- For broad AI engineering or LLM application work, lead core_work with the on-call investigator and the ' +
        'agent builder when both directly match. Quote the investigator’s résumé line from the start through ' +
        'both results and what he built, even if it also appears under a related skill. Include the builder’s impact too.',
      '- For product engineering roles that ask about strategy, lead with a product decision. Use both core_work ' +
        'quotes for that decision. For the résumé matcher, first quote the idea he cut and the test result that ' +
        'explains why, then quote what he shipped instead. Keep enough context even if a quote needs more words.',
      '- When a posting explicitly mentions a background in a field, even if optional, cite a relevant degree as ' +
        'a separate closest item alongside the work evidence. A job title alone does not ask for education.',
      '- Look up everything the posting asks for, as above. Then group it into about 20 items for a full posting, fewer for ' +
        'a short one. Asks that the same work answers are one item (designing, building, testing and deploying services), ' +
        'and so is an ask the posting repeats in other words. Keep asks apart when his record answers them differently: ' +
        'when he has done one and the site only shows related work for the other, they are two items, so a gap never ' +
        'hides inside a match. Several smaller asks with the same gap are one item that names them.',
      '- Match the method and scope the quote shows. Coded trading strategies using historical data and momentum ' +
        'indicators directly show data-driven and systematic strategy development. Judge live execution separately. ' +
        'Tuning service capacity (connection limits, load shedding or health checks) alone is closest for networking ' +
        'fundamentals in systems programming. If a reader would have to infer the skill, the item is closest.',
      '- Quote only the part that shows it, usually 8 to 20 words, still copied word for word. Keep the words that say who ' +
        'did it (such as "co-built" or "the team") and its result.',
    ].join('\n'),
    connect: (apiKey) => openaiClient(apiKey),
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
