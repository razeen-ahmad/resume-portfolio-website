// /api/chat: a visitor's question, answered with quotes from the site. In order: the kill switch, the
// request's shape, Turnstile's bot check, a reservation against the total budget, Jev's topic check (which
// kind of message it is), then Claude with the MCP's tools, whose reply streams each lookup, and a posting's matches as they're written, before the answer.
// The question itself is never stored or logged.
import { answerMaxUsd, answerQuestion, type AnswerResult, type OnMatches, type OnTool } from '../lib/assistant.ts';
import type { CitedAnswer } from '../lib/cited-answer.ts';
import { ERROR_REPLY, INCOMPLETE_REPLY, NOT_HUMAN_REPLY, PAUSED_REPLY } from '../lib/chat-config.ts';
import { MAX_BODY_CHARS, parseChatRequest, type ChatMessage } from '../lib/chat-request.ts';
import { eventStream } from '../lib/chat-stream.ts';
import { checkFollowUps, followUpContext, followUpsMaxUsd } from '../lib/follow-ups.ts';
import { checkTopic, gateMaxUsd, type GateResult } from '../lib/gate.ts';
import { declinedReply, fixedReply } from '../lib/routing.ts';
import type { ModelClient } from '../lib/providers.ts';
import type { Content } from '../lib/schema.ts';
import { verifyTurnstile } from '../lib/turnstile.ts';
import { stepPhrase } from '../lib/wait.ts';
import { readJson, reserveBudget } from './guard.ts';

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
  /** Null without the model provider's key: the chat then answers with an error and spends nothing. */
  model: ModelClient | null;
  /** Local only (`npm run preview:subscription`): answers come from here instead of the model's API. */
  answer?: (question: string, history: ChatMessage[], onTool?: OnTool, signal?: AbortSignal, onMatches?: OnMatches) => Promise<AnswerResult>;
  fetch: typeof fetch;
  now: Date;
  /** One line per question: what happened and what it cost, never what was asked. */
  log?: (entry: Record<string, unknown>) => void;
  /**
   * Keeps the Worker running after the visitor leaves, for about 30 s (Cloudflare's limit): long enough to stop the
   * answer, settle what it cost and log it. If that ever took longer, the line would be lost and the reservation would
   * count in full once it expires (RESERVATION_TTL_MS).
   */
  waitUntil?: (work: Promise<unknown>) => void;
}

// `answer` is plain text, for the history the page sends back. `cited`, on an answer, is what the page shows.
const replyBody = (kind: ChatKind, answer: string, cited?: CitedAnswer) => ({ answer, kind, ...(cited ? { cited } : {}) });
const reply = (kind: ChatKind, answer: string, status = 200) =>
  Response.json(replyBody(kind, answer), { status, headers: { 'cache-control': 'no-store' } });

export async function handleChat(request: Request, env: ChatEnv, deps: ChatDeps): Promise<Response> {
  const enabled = env.CHAT_ENABLED === 'true';
  if (request.method === 'GET') {
    return Response.json({ enabled, siteKey: env.TURNSTILE_SITE_KEY ?? null }, { headers: { 'cache-control': 'no-store' } });
  }
  if (request.method !== 'POST') return new Response(null, { status: 405, headers: { allow: 'GET, POST' } });

  const started = Date.now();
  // "left": the visitor left before the answer came, so it was stopped (Razeen, 2026-12-12). The line still counts the
  // question and what it cost.
  const log = (kind: ChatKind | 'left', extra: Record<string, unknown> = {}) => deps.log?.({ kind, ms: Date.now() - started, ...extra });
  if (!enabled) {
    log('paused', { reason: 'switched off' });
    return reply('paused', PAUSED_REPLY);
  }

  const read = await readJson(request, MAX_BODY_CHARS);
  if (!read.ok) return reply('error', read.error, read.status);
  const parsed = parseChatRequest(read.body);
  if (!parsed.ok) return reply('error', parsed.error, 400);
  const { question, history, turnstileToken } = parsed.value;

  if (!(await verifyTurnstile(turnstileToken, env.TURNSTILE_SECRET_KEY, deps.fetch))) {
    log('error', { reason: 'bot check failed' });
    return reply('error', NOT_HUMAN_REPLY, 403);
  }
  if (!deps.model && !deps.answer) {
    log('error', { reason: 'no model key' });
    return reply('error', ERROR_REPLY, 503);
  }

  // Reserve the most this question could cost before spending anything.
  const earlier = history.filter((m) => m.role === 'user').map((m) => m.content);
  const context = followUpContext(earlier, question);
  const maxUsd = gateMaxUsd(question, earlier) + answerMaxUsd(deps.content, question, history, deps.now) + followUpsMaxUsd(context);
  const id = crypto.randomUUID();
  const budget = await reserveBudget(deps.ledger, id, maxUsd, env.CHAT_BUDGET_USD);
  if (budget === 'unavailable') {
    log('error', { reason: 'budget ledger unavailable' });
    return reply('error', ERROR_REPLY, 503);
  }
  if (budget === 'full') {
    log('paused', { reason: 'budget reached', maxUsd });
    return reply('paused', PAUSED_REPLY);
  }

  // If this fails, the reservation expires and counts as spent in full.
  const settle = (usd: number) => deps.ledger.settle(id, usd).catch(() => {});
  const failed = (e: unknown) => log('error', { reason: e instanceof Error ? e.name : 'unexpected', maxUsd });
  let gate: GateResult;
  try {
    gate = await checkTopic(question, earlier, env.TYPESAFE_API_KEY, deps.fetch);
  } catch (e) {
    failed(e);
    await settle(maxUsd);
    return reply('error', ERROR_REPLY, 500);
  }
  const gateLog = { gate: gate.verdict, scores: gate.scores, gateError: gate.error };
  const fixed = fixedReply(gate.verdict);
  if (fixed) {
    log(fixed.kind, { ...gateLog, costUsd: gate.costUsd, maxUsd });
    await settle(gate.costUsd);
    return reply(fixed.kind, fixed.text);
  }

  // Claude takes seconds, so its reply streams: each lookup's phrase as it's made (wait.ts), then the answer. The
  // status is sent first, so from here an error is told in the answer. A visitor who leaves stops the answer: Cloudflare
  // aborts request.signal when they disconnect (by default from compatibility date 2026-11-17; see wrangler.jsonc).
  const left = request.signal;
  const stream = eventStream();
  const onTool: OnTool = (name, input) => {
    const step = stepPhrase(deps.content, name, input);
    if (step) void stream.send({ step });
  };
  let firstMatchMs: number | undefined;
  const onMatches: OnMatches = (matches) => {
    if (left.aborted) return;
    firstMatchMs ??= Date.now() - started;
    void stream.send({ matches });
  };
  const answered = (async () => {
    let spentUsd = maxUsd; // until the calls report their cost, assume the most
    let final = replyBody('error', ERROR_REPLY);
    try {
      const a = deps.answer
        ? await deps.answer(question, history, onTool, left, onMatches)
        : await answerQuestion(deps.model!, deps.content, question, history, deps.now, onTool, left, onMatches);
      // Jev checks the follow-ups before the answer goes, so each shows with its match (Razeen, 2026-12-12).
      const follow = a.cited && !left.aborted ? await checkFollowUps(a.cited, context, env.TYPESAFE_API_KEY, deps.fetch) : undefined;
      const cited = follow?.cited ?? a.cited;
      spentUsd = gate.costUsd + a.costUsd + (follow?.costUsd ?? 0);
      const declined = a.kind === 'off_topic' ? declinedReply(gate) : undefined;
      const kind: ChatKind = declined ? declined.kind : a.kind === 'answer' ? 'answer' : 'error';
      const followUps = follow?.given ? { given: follow.given, shown: cited?.followUps?.length ?? 0, ...(follow.error ? { error: follow.error } : {}) } : undefined;
      log(left.aborted ? 'left' : kind, { ...gateLog, answer: a.kind, calls: a.calls, tools: a.tools, error: a.error, costUsd: spentUsd, maxUsd, tokens: a.tokens, ...(firstMatchMs ? { firstMatchMs } : {}), ...(followUps ? { followUps } : {}) });
      if (a.kind === 'answer') final = replyBody('answer', a.text, cited);
      else if (declined) final = replyBody(declined.kind, declined.text);
      else if (a.kind === 'incomplete') final = replyBody('error', INCOMPLETE_REPLY);
    } catch (e) {
      if (left.aborted) log('left', { ...gateLog, maxUsd });
      else failed(e);
    }
    await settle(spentUsd);
    if (left.aborted) return; // no one to send it to: a write would wait for a reader forever
    await stream.send(final);
    await stream.close();
  })();
  deps.waitUntil?.(answered);
  return stream.response;
}
