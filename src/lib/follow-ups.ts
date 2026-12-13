// The questions shown under an answer for the visitor to ask next (Razeen, 2026-12-10 and 12-12). The model writes
// them with its answer and code checks them there (cited-answer.ts). Then Jev must sort each as a career question,
// as the chat's topic check would once it's asked, so a button never leads to an off-topic reply. They're checked
// before the answer is sent, so each shows with its match. Shared by the Worker and the eval, so the eval sees what
// a visitor would.
import { FOLLOW_UPS } from './chat-config.ts';
import type { CitedAnswer } from './cited-answer.ts';
import { checkTopic, gateMaxUsd } from './gate.ts';

/**
 * How long the answer waits on Jev for its follow-ups. Jev's slowest answer so far took 209 ms (gate.ts); past this,
 * the answer goes without them rather than keep the visitor waiting.
 */
export const FOLLOW_UP_TIMEOUT_MS = 1000;

/**
 * The visitor's questions Jev reads with each follow-up, as it would read them once the follow-up is asked: the latest
 * two, as many earlier questions as the topic check gets.
 */
export const followUpContext = (earlier: string[], question: string) => [...earlier, question].slice(-2);

/**
 * Most checking one answer's follow-ups can cost, set aside before they're written: each at its longest. A character
 * is at most 6 bytes in Jev's JSON (an escaped control character), so `maxChars` of them is at most that many bytes.
 */
export const followUpsMaxUsd = (context: string[]) => FOLLOW_UPS.max * gateMaxUsd('x'.repeat(FOLLOW_UPS.maxChars * 6), context);

export interface CheckedFollowUps {
  /** The answer with only the follow-ups Jev sorted as career questions. */
  cited: CitedAnswer;
  /** How many there were before Jev's check. */
  given: number;
  costUsd: number;
  /** Why Jev couldn't check one (no key, an error or the timeout). A follow-up it couldn't check doesn't show. */
  error?: string;
}

/** Keeps the follow-ups Jev sorts as career questions, checking them all at once. */
export async function checkFollowUps(
  cited: CitedAnswer,
  context: string[],
  apiKey: string | undefined,
  fetchFn: typeof fetch = fetch,
  timeoutMs = FOLLOW_UP_TIMEOUT_MS,
): Promise<CheckedFollowUps> {
  const { followUps: given = [], ...rest } = cited;
  if (!given.length) return { cited, given: 0, costUsd: 0 };
  const results = await Promise.all(given.map((f) => checkTopic(f.question, context, apiKey, fetchFn, timeoutMs)));
  const costUsd = results.reduce((n, r) => n + r.costUsd, 0);
  const error = results.find((r) => r.error)?.error;
  const kept = given.filter((_, i) => results[i].verdict === 'career'); // "unknown" when Jev couldn't check it
  return { cited: kept.length ? { ...rest, followUps: kept } : rest, given: given.length, costUsd, ...(error ? { error } : {}) };
}
