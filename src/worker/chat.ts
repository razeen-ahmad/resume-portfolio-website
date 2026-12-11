// /api/chat: a visitor's question, answered with quotes from the site. In order: the kill switch, the
// request's shape, Turnstile's bot check, a reservation against the total budget, Jev's topic check (which
// kind of message it is), then Claude with the MCP's tools. The question itself is never stored or logged.
import { answerMaxUsd, answerQuestion, type AnswerResult, type MessagesClient } from '../lib/assistant.ts';
import type { CitedAnswer } from '../lib/cited-answer.ts';
import { ERROR_REPLY, INCOMPLETE_REPLY, NOT_HUMAN_REPLY, PAUSED_REPLY } from '../lib/chat-config.ts';
import { MAX_BODY_CHARS, parseChatRequest, type ChatMessage } from '../lib/chat-request.ts';
import { checkTopic, gateMaxUsd } from '../lib/gate.ts';
import { declinedReply, fixedReply } from '../lib/routing.ts';
import type { Content } from '../lib/schema.ts';
import { verifyTurnstile } from '../lib/turnstile.ts';

export type ChatKind = 'answer' | 'off_topic' | 'paused' | 'error';

/** Vars (wrangler.jsonc) and secrets (wrangler secret) the chat reads. */
export interface ChatEnv {
  CHAT_ENABLED?: string; // "true" turns the chat on; anything else pauses it
  CHAT_BUDGET_USD?: string; // total spend cap, not monthly
  TURNSTILE_SITE_KEY?: string; // public; the /ask page fetches it from here
  TURNSTILE_SECRET_KEY?: string;
  TYPESAFE_API_KEY?: string;
}

/** The budget ledger (the ChatBudget Durable Object), as the handler uses it. */
export interface Ledger {
  reserve(id: string, amountUsd: number, capUsd: number): Promise<boolean>;
  settle(id: string, actualUsd: number): Promise<void>;
}

export interface ChatDeps {
  content: Content;
  ledger: Ledger;
  /** Null without an Anthropic key: the chat then answers with an error and spends nothing. */
  claude: MessagesClient | null;
  /** Local only (`npm run preview:subscription`): answers come from here instead of Claude on the API. */
  answer?: (question: string, history: ChatMessage[]) => Promise<AnswerResult>;
  fetch: typeof fetch;
  now: Date;
  /** One line per question: what happened and what it cost, never what was asked. */
  log?: (entry: Record<string, unknown>) => void;
}

// `answer` is plain text, for the history the page sends back. `cited`, on an answer, is what the page shows.
const reply = (kind: ChatKind, answer: string, status = 200, cited?: CitedAnswer) =>
  Response.json({ answer, kind, ...(cited ? { cited } : {}) }, { status, headers: { 'cache-control': 'no-store' } });

export async function handleChat(request: Request, env: ChatEnv, deps: ChatDeps): Promise<Response> {
  const enabled = env.CHAT_ENABLED === 'true';
  if (request.method === 'GET') {
    return Response.json({ enabled, siteKey: env.TURNSTILE_SITE_KEY ?? null }, { headers: { 'cache-control': 'no-store' } });
  }
  if (request.method !== 'POST') return new Response(null, { status: 405, headers: { allow: 'GET, POST' } });

  const started = Date.now();
  const log = (kind: ChatKind, extra: Record<string, unknown> = {}) => deps.log?.({ kind, ms: Date.now() - started, ...extra });
  if (!enabled) {
    log('paused', { reason: 'switched off' });
    return reply('paused', PAUSED_REPLY);
  }

  const raw = await request.text();
  if (raw.length > MAX_BODY_CHARS) return reply('error', 'That message is too long.', 413);
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return reply('error', 'Send a JSON object.', 400);
  }
  const parsed = parseChatRequest(body);
  if (!parsed.ok) return reply('error', parsed.error, 400);
  const { question, history, turnstileToken } = parsed.value;

  if (!(await verifyTurnstile(turnstileToken, env.TURNSTILE_SECRET_KEY, deps.fetch))) {
    log('error', { reason: 'bot check failed' });
    return reply('error', NOT_HUMAN_REPLY, 403);
  }
  if (!deps.claude && !deps.answer) {
    log('error', { reason: 'no Anthropic key' });
    return reply('error', ERROR_REPLY, 503);
  }

  // Reserve the most this question could cost before spending anything.
  const cap = Number(env.CHAT_BUDGET_USD);
  const earlier = history.filter((m) => m.role === 'user').map((m) => m.content);
  const maxUsd = gateMaxUsd(question, earlier) + answerMaxUsd(deps.content.profile.name, question, history);
  const id = crypto.randomUUID();
  let reserved: boolean;
  try {
    reserved = Number.isFinite(cap) && cap > 0 && (await deps.ledger.reserve(id, maxUsd, cap));
  } catch {
    log('error', { reason: 'budget ledger unavailable' });
    return reply('error', ERROR_REPLY, 503);
  }
  if (!reserved) {
    log('paused', { reason: 'budget reached', maxUsd });
    return reply('paused', PAUSED_REPLY);
  }

  let spentUsd = maxUsd; // until the calls report their cost, assume the most
  try {
    const gate = await checkTopic(question, earlier, env.TYPESAFE_API_KEY, deps.fetch);
    const gateLog = { gate: gate.verdict, scores: gate.scores, gateError: gate.error };
    const fixed = fixedReply(gate.verdict);
    if (fixed) {
      spentUsd = gate.costUsd;
      log(fixed.kind, { ...gateLog, costUsd: spentUsd, maxUsd });
      return reply(fixed.kind, fixed.text);
    }
    const a = deps.answer ? await deps.answer(question, history) : await answerQuestion(deps.claude!, deps.content, question, history, deps.now);
    spentUsd = gate.costUsd + a.costUsd;
    const declined = a.kind === 'off_topic' ? declinedReply(gate) : undefined;
    const kind: ChatKind = declined ? declined.kind : a.kind === 'answer' ? 'answer' : 'error';
    log(kind, { ...gateLog, answer: a.kind, calls: a.calls, tools: a.tools, error: a.error, costUsd: spentUsd, maxUsd, tokens: a.tokens });
    if (a.kind === 'answer') return reply('answer', a.text, 200, a.cited);
    if (declined) return reply(declined.kind, declined.text);
    if (a.kind === 'incomplete') return reply('error', INCOMPLETE_REPLY);
    return reply('error', ERROR_REPLY, 502);
  } catch (e) {
    log('error', { reason: e instanceof Error ? e.name : 'unexpected', maxUsd });
    return reply('error', ERROR_REPLY, 500);
  } finally {
    // If this fails, the reservation expires and counts as spent in full.
    await deps.ledger.settle(id, spentUsd).catch(() => {});
  }
}
