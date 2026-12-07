// The chat's first step: is this message about Razeen's career at all? Jev (TypeSafe AI's decision model)
// answers that yes/no question for a fraction of a cent, so off-topic messages never reach Claude.
//
// To refine the gate, edit GATE below: `question` is what Jev is asked about each message, `yes` and `no`
// say what counts as each answer, and `threshold` is the cutoff: Jev returns the probability (0 to 1) that
// the answer is yes, and below the threshold the chat declines. Add example messages to test/gate.test.ts as
// the spec. The gate is a cost filter, not a wall: Claude's own instructions decline off-topic messages
// that get through.
import { JEV_INPUT_PER_MTOK } from './cost.ts';

export const GATE = {
  question:
    "Is this message a question or request about Razeen Ahmad as a professional: his career, work history, skills, " +
    'projects, education, or fit for a role (including a pasted job posting), or how to contact or hire him?',
  yes: "It asks about Razeen's work, experience, skills, projects, education, availability or fit for a role, or how to reach him.",
  no: 'Anything else: general knowledge, coding help, creative writing, chit-chat, or questions about other people or topics.',
  threshold: 0.5,
};

export const JEV_URL = 'https://api.typesafe.ai/v1/systemone';
export const JEV_TIMEOUT_MS = 2000;

export interface GateResult {
  /** "unknown" when Jev couldn't answer (no key, error, timeout): the chat goes on to Claude. */
  verdict: 'career' | 'other' | 'unknown';
  probability?: number;
  costUsd: number;
  error?: string;
}

/** The text Jev reads: the message, plus the visitor's earlier questions so a follow-up ("and Python?") keeps its context. */
export function gateState(question: string, earlierQuestions: string[]) {
  return earlierQuestions.length ? { message: question, earlier_questions_in_this_chat: earlierQuestions } : question;
}

// The request body Jev reads. Its billed input is the text of this body plus its own framing.
const jevBody = (question: string, earlierQuestions: string[]) => ({
  model: 'jev-latest',
  state: gateState(question, earlierQuestions),
  questions: { career: { type: 'noul', instructions: GATE.question, criteria: { true: GATE.yes, false: GATE.no } } },
});

/** Most the check can cost: a token is at least one byte, plus a generous 2,000 tokens of Jev's own framing. */
export function gateMaxUsd(question: string, earlierQuestions: string[]): number {
  const bytes = new TextEncoder().encode(JSON.stringify(jevBody(question, earlierQuestions))).length;
  return ((bytes + 2000) * JEV_INPUT_PER_MTOK) / 1e6;
}

export async function checkTopic(
  question: string,
  earlierQuestions: string[],
  apiKey: string | undefined,
  fetchFn: typeof fetch = fetch,
  timeoutMs = JEV_TIMEOUT_MS,
): Promise<GateResult> {
  if (!apiKey) return { verdict: 'unknown', costUsd: 0, error: 'no TypeSafe key' };
  try {
    const res = await fetchFn(JEV_URL, {
      method: 'POST',
      headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' },
      body: JSON.stringify(jevBody(question, earlierQuestions)),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) return { verdict: 'unknown', costUsd: 0, error: `Jev returned ${res.status}` };
    const body = (await res.json()) as { answers?: { career?: { noul?: unknown } }; usage?: { input_tokens?: unknown } };
    const p = body.answers?.career?.noul;
    const tokens = typeof body.usage?.input_tokens === 'number' ? body.usage.input_tokens : 0;
    const costUsd = (tokens * JEV_INPUT_PER_MTOK) / 1e6;
    if (typeof p !== 'number') return { verdict: 'unknown', costUsd, error: 'Jev gave no probability' };
    return { verdict: p >= GATE.threshold ? 'career' : 'other', probability: p, costUsd };
  } catch (e) {
    return { verdict: 'unknown', costUsd: 0, error: e instanceof Error ? e.name : 'Jev call failed' };
  }
}
