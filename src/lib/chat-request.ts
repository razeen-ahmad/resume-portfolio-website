// What a visitor's browser may send to /api/chat, checked before anything else runs.
import { LIMITS } from './chat-config.ts';

export interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface ChatRequest {
  question: string;
  /** Earlier turns, oldest first: whole question-and-answer pairs, so the new question follows an answer. */
  history: ChatMessage[];
  turnstileToken: string;
}

/** Room for the largest valid request plus JSON escaping; a bigger body is refused unread. */
export const MAX_BODY_CHARS = 4 * (LIMITS.questionChars + LIMITS.historyChars) + 4096;

export function parseChatRequest(body: unknown): { ok: true; value: ChatRequest } | { ok: false; error: string } {
  const fail = (error: string) => ({ ok: false as const, error });
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return fail('Send a JSON object.');
  const { question, history = [], turnstileToken } = body as Record<string, unknown>;

  if (typeof question !== 'string' || !question.trim()) return fail('Ask a question.');
  if (question.length > LIMITS.questionChars) return fail(`Questions can be up to ${LIMITS.questionChars.toLocaleString('en-US')} characters.`);
  if (typeof turnstileToken !== 'string' || !turnstileToken) return fail('Missing the bot check token.');

  if (!Array.isArray(history) || history.length > LIMITS.historyMessages) return fail(`history: at most ${LIMITS.historyMessages} messages.`);
  const turns: ChatMessage[] = [];
  for (const [i, m] of history.entries()) {
    const { role, content } = (typeof m === 'object' && m !== null ? m : {}) as Record<string, unknown>;
    const expected = i % 2 === 0 ? 'user' : 'assistant';
    if (role !== expected || typeof content !== 'string' || !content.trim()) return fail('history: alternating user and assistant messages, as plain strings.');
    turns.push({ role: expected, content });
  }
  if (turns.length % 2 !== 0) return fail('history: whole question-and-answer pairs.');
  if (turns.reduce((n, m) => n + m.content.length, 0) > LIMITS.historyChars) return fail(`history: up to ${LIMITS.historyChars.toLocaleString('en-US')} characters in all.`);

  return { ok: true, value: { question: question.trim(), history: turns, turnstileToken } };
}
