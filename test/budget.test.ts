// The spending cap: worst cases computed from the caps, reserved before any call, settled after.
import { readFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';
import { answerMaxUsd, callMaxUsd, OVERHEAD_TOKENS, TOOL_OUTPUT_MAX_BYTES } from '../src/lib/assistant.ts';
import { content } from '../src/lib/content.ts';
import { memoryStore, reserve, RESERVATION_TTL_MS, settle, status } from '../src/lib/budget.ts';
import { ANSWER, LIMITS } from '../src/lib/chat-config.ts';
import { callCostUsd, costUsd } from '../src/lib/cost.ts';

const T0 = Date.UTC(2026, 11, 7);

describe('prices', () => {
  it('Haiku 5.5: $0.10/M in, $0.50/M out, 5x for a prompt over 100,000 tokens', () => {
    expect(costUsd('claude-haiku-5-5', { input_tokens: 1e6, output_tokens: 1e6 })).toBeCloseTo(0.6, 9);
    expect(callCostUsd('claude-haiku-5-5', { input_tokens: 100_000, output_tokens: 0 })).toBeCloseTo(0.01, 9);
    expect(callCostUsd('claude-haiku-5-5', { input_tokens: 100_001, output_tokens: 1000 })).toBeCloseTo(5 * (100_001 * 0.1 + 1000 * 0.5) / 1e6, 9);
  });
});

describe('worst case per question', () => {
  it('adds up one call per tool round plus the answer, each at its caps', () => {
    const prompt = 5000;
    const expected = Array.from({ length: ANSWER.maxToolRounds + 1 }, (_, k) =>
      callCostUsd(ANSWER.model, {
        input_tokens: 0,
        cache_creation_input_tokens: OVERHEAD_TOKENS + prompt + (k ? TOOL_OUTPUT_MAX_BYTES : 0) + k * ANSWER.maxTokens,
        output_tokens: ANSWER.maxTokens,
      })!,
    ).reduce((a, b) => a + b);
    let sum = 0;
    for (let k = 0; k <= ANSWER.maxToolRounds; k++) sum += callMaxUsd(k, prompt);
    expect(sum).toBeCloseTo(expected, 12);
  });

  // CHAT_BUDGET_USD as deployed, read from wrangler.jsonc. Every valid question must fit under it, or the chat would
  // refuse the biggest ones as "paused" even with nothing spent.
  const CAP_USD = Number(readFileSync('wrangler.jsonc', 'utf8').match(/"CHAT_BUDGET_USD":\s*"([\d.]+)"/)?.[1]);
  it('fits under the total cap, even for the largest question allowed', () => {
    const short = answerMaxUsd(content, 'Has Razeen used Python?', [], new Date(T0));
    const largest = answerMaxUsd(content, '漢'.repeat(LIMITS.questionChars), [], new Date(T0));
    expect(short).toBeGreaterThan(0.02);
    expect(largest).toBeGreaterThan(short);
    expect(largest).toBeLessThan(CAP_USD);
  });
});

describe('ledger', () => {
  it('reserves under the cap and refuses what would pass it, counting open reservations', () => {
    const s = memoryStore();
    expect(reserve(s, 'a', 0.6, 1.5, T0)).toBe(true);
    expect(reserve(s, 'b', 0.6, 1.5, T0)).toBe(true);
    expect(reserve(s, 'c', 0.6, 1.5, T0)).toBe(false);
    expect(status(s, T0)).toEqual({ spentUsd: 0, reservedUsd: 1.2 });
  });

  it('settles with the actual cost and frees the rest', () => {
    const s = memoryStore();
    reserve(s, 'a', 0.05, 1.5, T0);
    settle(s, 'a', 0.004);
    expect(status(s, T0)).toEqual({ spentUsd: 0.004, reservedUsd: 0 });
    settle(s, 'a', 0.004); // twice changes nothing
    expect(status(s, T0).spentUsd).toBe(0.004);
  });

  it('pauses once spending reaches the cap', () => {
    const s = memoryStore();
    s.setSpent(1.49);
    expect(reserve(s, 'a', 0.02, 1.5, T0)).toBe(false);
    expect(reserve(s, 'b', 0.01, 1.5, T0)).toBe(true);
  });

  it('counts a reservation never settled as spent in full, once it expires', () => {
    const s = memoryStore();
    reserve(s, 'lost', 0.05, 1.5, T0);
    expect(status(s, T0 + RESERVATION_TTL_MS)).toEqual({ spentUsd: 0, reservedUsd: 0.05 });
    expect(status(s, T0 + RESERVATION_TTL_MS + 1)).toEqual({ spentUsd: 0.05, reservedUsd: 0 });
    settle(s, 'lost', 0.001); // too late: already counted in full
    expect(status(s, T0 + RESERVATION_TTL_MS + 2).spentUsd).toBe(0.05);
  });
});
