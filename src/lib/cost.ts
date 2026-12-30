// Dollar cost of a call from its recorded token usage, for the eval and the chatbot alike. Prices are USD per
// million tokens: each model's are with its provider (providers.ts), and TypeSafe's Jev's are here (checked 2026-12-07).
import { PRICES } from './providers.ts';

export interface Usage {
  input_tokens: number;
  output_tokens: number;
  cache_creation_input_tokens?: number | null;
  cache_read_input_tokens?: number | null;
}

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
  const cacheWrite = (u.cache_creation_input_tokens ?? 0) * p.cacheWrite;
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
