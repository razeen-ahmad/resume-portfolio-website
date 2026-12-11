// Dollar cost of a call from its recorded token usage, for the eval and the chatbot alike. Prices are USD per
// million tokens: Anthropic list prices for prompts up to 100,000 tokens (checked 2026-12-07), and TypeSafe's
// Jev (checked 2026-12-07). Cache writes use the 5-minute rate (1.25x input).
export interface Usage {
  input_tokens: number;
  output_tokens: number;
  cache_creation_input_tokens?: number | null;
  cache_read_input_tokens?: number | null;
}

// `longPrompt`: every rate is multiplied by this factor when a prompt is over 100,000 tokens (Haiku 5.5's
// published tiers). Opus 5.5 and Sonnet 5.5 have none: their whole context window is at these rates (checked
// 2026-12-10), so the chat's worst-case bound holds at any prompt size.
export const PRICES: Record<string, { input: number; output: number; cacheRead: number; longPrompt?: number }> = {
  'claude-opus-5-5': { input: 4, output: 20, cacheRead: 0.2 },
  'claude-sonnet-5-5': { input: 2, output: 10, cacheRead: 0.1 },
  'claude-haiku-5-5': { input: 0.1, output: 0.5, cacheRead: 0.01, longPrompt: 5 },
};
export const LONG_PROMPT_TOKENS = 100_000;

/** TypeSafe's Jev: input tokens only; output is free. */
export const JEV_INPUT_PER_MTOK = 0.042;

/**
 * Cost of usage at the base rates. Null when the model has no price here, so a missing price never reads as $0.
 * The eval sums usage over an answer's calls, so this ignores the long-prompt tier; use callCostUsd for one call.
 */
export function costUsd(model: string, u: Usage): number | null {
  const p = PRICES[model];
  if (!p) return null;
  const cacheWrite = (u.cache_creation_input_tokens ?? 0) * p.input * 1.25;
  return (u.input_tokens * p.input + u.output_tokens * p.output + (u.cache_read_input_tokens ?? 0) * p.cacheRead + cacheWrite) / 1e6;
}

/** Cost of one call, at the long-prompt rates when its prompt is over 100,000 tokens. */
export function callCostUsd(model: string, u: Usage): number | null {
  const base = costUsd(model, u);
  const prompt = u.input_tokens + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0);
  return base === null ? null : base * (prompt > LONG_PROMPT_TOKENS ? (PRICES[model].longPrompt ?? 1) : 1);
}

export function addUsage(a: Usage, b: Usage): Usage {
  return {
    input_tokens: a.input_tokens + b.input_tokens,
    output_tokens: a.output_tokens + b.output_tokens,
    cache_creation_input_tokens: (a.cache_creation_input_tokens ?? 0) + (b.cache_creation_input_tokens ?? 0),
    cache_read_input_tokens: (a.cache_read_input_tokens ?? 0) + (b.cache_read_input_tokens ?? 0),
  };
}

export const NO_USAGE: Usage = { input_tokens: 0, output_tokens: 0, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 };
