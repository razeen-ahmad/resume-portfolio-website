// The chat's first step: what kind of message is this? Jev (TypeSafe AI's decision model) answers six yes/no
// questions about it in one call, for a fraction of a cent: is it about Razeen's career, a job posting, about this
// site, a request of Razeen, a greeting, or thanks? route() picks the kind, and the kind decides what happens next
// (src/lib/routing.ts): career questions, postings and requests go to Claude, site questions, greetings and thanks
// get a fixed reply, and anything else gets the off-topic reply without reaching Claude.
//
// To refine the gate, edit GATE below: each question's `instructions` are what Jev is asked about the message, `yes`
// and `no` say what counts as each answer, and `threshold` is the cutoff: Jev returns the probability (0 to 1) that
// the answer is yes. Add example messages to test/gate.test.ts as the spec. The gate is a cost filter, not a wall:
// Claude's own instructions decline off-topic messages that get through.
//
// This wording came out of seven rounds of testing (2026-12-11), on 167 messages three times each: every career
// question and job posting scored 0.69 or more, no off-topic message passed, and 500 of the 501 got the right kind.
import { JEV_INPUT_PER_MTOK } from './cost.ts';

const HERE = "This message was typed into the chat box on Razeen Ahmad's portfolio website.";

export const GATE = {
  questions: {
    career: {
      instructions:
        "This message was typed into the chat box on Razeen Ahmad's portfolio website, where visitors ask about him, so a " +
        "message that doesn't name anyone is about him. Is it a question or request about Razeen as a professional: who he " +
        'is, his career, work history, skills, tools, projects, education, location, availability, how to contact him, or fit ' +
        'for a role? A bare skill, technology, practice or concept, with or without a question mark (such as "Rust?", ' +
        '"Kubernetes experience?" or "rate limiting"), asks whether he has done it or worked with it. But a request to ' +
        'explain, define or teach something ("What is X?", "Explain X", "How do I X?") is general knowledge, not a question ' +
        'about him, unless it asks about his use of it. So is a question about other people, such as other candidates or ' +
        'engineers, unless it compares them with him.',
      yes:
        'It asks who Razeen is, or about his work, experience, skills, projects, education, location, availability, contact ' +
        'details or fit for a role, even in a few words or without naming him.',
      no:
        'It is about something else: a request to explain, define or teach a concept, general knowledge, coding or writing ' +
        "help, the visitor's own career or documents, other people (including other candidates) or companies, or chit-chat.",
    },
    posting: {
      instructions: 'Is this message a job posting or job description, pasted whole or in part, with or without a question?',
      yes: 'It describes a job: the role, its responsibilities, requirements or qualifications, possibly with the company, pay or benefits.',
      no: 'It is not a job posting or job description.',
    },
    site: {
      instructions:
        `${HERE} Does it ask about this website or its chat itself: how it works or was built, what it is built with, its ` +
        'code, its MCP server, or the AI behind the chat?',
      yes: 'It asks how this site, its chat or its MCP server works, what it is built with or runs on, who made it, or where its code is.',
      no: "It is about something else, such as Razeen's own experience or skills, or a general question about technology.",
    },
    request: {
      instructions:
        `${HERE} Does it ask Razeen to do something for or with the visitor: review their résumé or work, give advice or ` +
        'feedback, mentor them, refer them, meet, talk, collaborate, speak or help? A request for the chat itself to write, ' +
        'edit or produce something, such as a cover letter, an essay or code, is not a request of Razeen.',
      yes: "It asks for Razeen's time or help, or to meet, talk or work with him.",
      no:
        'It asks nothing of Razeen himself: a question about his background or skills, a general question, or a request for ' +
        'the chat to write or produce something.',
    },
    greeting: {
      instructions:
        `${HERE} Is it only a greeting or small talk, or a question about what this chat can do or who it is, with no other ` +
        'question or request?',
      yes: 'It is a greeting (such as hi or good morning), small talk like how are you, or asks what this chat can do or who it is.',
      no:
        'It asks or requests something specific, about Razeen or anything else, including how this site or chat works, what ' +
        'it is built with or what AI it uses. Thanks or a goodbye is not a greeting.',
    },
    thanks: {
      instructions:
        `${HERE} Is it only thanks, an acknowledgment of an answer or a goodbye, such as "thanks!", "great, that helps" or ` +
        '"bye", with no other question or request?',
      yes: 'It thanks the chat, acknowledges an answer (such as ok, great or that helps) or says goodbye, and asks nothing else.',
      no: 'It greets, or asks or requests something, about Razeen or anything else.',
    },
  },
  threshold: 0.5,
};

export type MessageKind = keyof typeof GATE.questions;
export const KINDS = Object.keys(GATE.questions) as MessageKind[];
/** Jev's probability that the answer is yes, for each question. */
export type Scores = Record<MessageKind, number>;

/**
 * The message's kind: the kind whose score is highest, if that score is at least the threshold, or "off" when
 * none is. Highest wins rather than a fixed order, because the career question also scores high on site questions,
 * requests and greetings (up to 0.93), so asking it first would send those to Claude, and no other order passes
 * every close call either. A tie goes to the kind listed first in GATE. test/gate.test.ts is its spec.
 */
export function route(scores: Scores, threshold: number): MessageKind | 'off' {
  let best = KINDS[0];
  for (const kind of KINDS) {
    if (scores[kind] > scores[best]) best = kind;
  }
  return scores[best] >= threshold ? best : 'off';
}

export const JEV_URL = 'https://api.typesafe.ai/v1/systemone';
// Jev answered its six questions in 141 ms at p95 and 209 ms at most (2026-12-11). Past this, the chat goes on to Claude
// without it, which costs a Claude call, so it allows plenty of room (Razeen, 2026-12-11: raised from 2 s).
export const JEV_TIMEOUT_MS = 4000;

export interface GateResult {
  /** The kind route() picked. "unknown" when Jev couldn't answer (no key, error, timeout): the chat goes on to Claude. */
  verdict: MessageKind | 'off' | 'unknown';
  scores?: Scores;
  costUsd: number;
  error?: string;
}

/** The text Jev reads: the message, plus the visitor's earlier questions so a follow-up ("and Python?") keeps its context. */
export function gateState(question: string, earlierQuestions: string[]) {
  return earlierQuestions.length ? { message: question, earlier_questions_in_this_chat: earlierQuestions } : question;
}

// The request body Jev reads. Its billed input is the text of this body plus its own framing.
export const jevBody = (question: string, earlierQuestions: string[]) => ({
  model: 'jev-latest',
  state: gateState(question, earlierQuestions),
  questions: Object.fromEntries(
    KINDS.map((k) => {
      const q = GATE.questions[k];
      return [k, { type: 'noul', instructions: q.instructions, criteria: { true: q.yes, false: q.no } }];
    }),
  ),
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
    const body = (await res.json()) as { answers?: Record<string, { noul?: unknown } | undefined>; usage?: { input_tokens?: unknown } };
    const tokens = typeof body.usage?.input_tokens === 'number' ? body.usage.input_tokens : 0;
    const costUsd = (tokens * JEV_INPUT_PER_MTOK) / 1e6;
    const scores = Object.fromEntries(KINDS.map((k) => [k, body.answers?.[k]?.noul])) as Record<MessageKind, unknown>;
    if (!KINDS.every((k) => typeof scores[k] === 'number')) return { verdict: 'unknown', costUsd, error: 'Jev gave no probability' };
    return { verdict: route(scores as Scores, GATE.threshold), scores: scores as Scores, costUsd };
  } catch (e) {
    return { verdict: 'unknown', costUsd: 0, error: e instanceof Error ? e.name : 'Jev call failed' };
  }
}
