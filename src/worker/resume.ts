// /api/resume: a pasted job posting, matched to the closest ready-made résumé version. In order, as for the chat: the
// kill switch, the request's shape, Turnstile's bot check, a reservation against the total budget, then one Claude
// call. The reply names a version whose PDF is already on the site. The posting itself is never stored or logged.
import type { MessagesClient } from '../lib/assistant.ts';
import { NOT_HUMAN_REPLY } from '../lib/chat-config.ts';
import { POSTING_CHARS, POSTING_ERROR, POSTING_PAUSED } from '../lib/resume-config.ts';
import { pickMaxUsd, pickVersion, type PickResult } from '../lib/resume-pick.ts';
import type { ResumeVersion } from '../lib/schema.ts';
import { verifyTurnstile } from '../lib/turnstile.ts';
import type { ChatEnv, Ledger } from './chat.ts';
import { readJson, reserveBudget } from './guard.ts';

export interface ResumeDeps {
  versions: ResumeVersion[];
  ledger: Ledger;
  /** Null without an Anthropic key: the match then fails and spends nothing. */
  claude: MessagesClient | null;
  /** Local only (`npm run preview:subscription`): matches come from here instead of Claude on the API. */
  pick?: (posting: string) => Promise<PickResult>;
  fetch: typeof fetch;
  /** One line per posting: which version it got and what it cost, never what was pasted. */
  log?: (entry: Record<string, unknown>) => void;
  /** Lets a match finish, settle and log if the visitor leaves. */
  waitUntil?: (work: Promise<unknown>) => void;
}

/** "version" carries the closest version's file, or null when none fits; the others say why in `message`. */
export type ResumeReply = { kind: 'version'; file: string | null } | { kind: 'paused' | 'error'; message: string };

const reply = (body: ResumeReply, status = 200) => Response.json(body, { status, headers: { 'cache-control': 'no-store' } });

export async function handleResume(request: Request, env: ChatEnv, deps: ResumeDeps): Promise<Response> {
  if (request.method !== 'POST') return new Response(null, { status: 405, headers: { allow: 'POST' } });
  const started = Date.now();
  const log = (kind: string, extra: Record<string, unknown> = {}) => deps.log?.({ kind, ms: Date.now() - started, ...extra });
  const paused = (reason: string, extra: Record<string, unknown> = {}) => (log('paused', { reason, ...extra }), reply({ kind: 'paused', message: POSTING_PAUSED }));
  const error = (message: string, status: number, reason?: string) => (reason && log('error', { reason }), reply({ kind: 'error', message }, status));

  if (env.CHAT_ENABLED !== 'true') return paused('switched off');
  const read = await readJson(request, 2 * POSTING_CHARS + 4096); // room for JSON escaping and the token
  if (!read.ok) return error(read.error, read.status);
  const { posting, turnstileToken } = (typeof read.body === 'object' && read.body !== null ? read.body : {}) as Record<string, unknown>;
  if (typeof posting !== 'string' || !posting.trim()) return error('Paste a job posting.', 400);
  if (posting.length > POSTING_CHARS) return error(`A posting can be up to ${POSTING_CHARS.toLocaleString('en-US')} characters.`, 400);
  if (typeof turnstileToken !== 'string' || !turnstileToken) return error('Missing the bot check token.', 400);

  if (!(await verifyTurnstile(turnstileToken, env.TURNSTILE_SECRET_KEY, deps.fetch))) return error(NOT_HUMAN_REPLY, 403, 'bot check failed');
  const { claude, pick, versions } = deps;
  if (!claude && !pick) return error(POSTING_ERROR, 503, 'no Anthropic key');

  const id = crypto.randomUUID();
  const maxUsd = pickMaxUsd(versions, posting);
  const budget = await reserveBudget(deps.ledger, id, maxUsd, env.CHAT_BUDGET_USD);
  if (budget === 'unavailable') return error(POSTING_ERROR, 503, 'budget ledger unavailable');
  if (budget === 'full') return paused('budget reached', { maxUsd });

  const work = (async () => {
    const r = await (pick ? pick(posting) : pickVersion(claude!, versions, posting)).catch((): PickResult => ({ costUsd: maxUsd, error: 'unexpected' }));
    // If this fails, the reservation expires and counts as spent in full.
    await deps.ledger.settle(id, r.costUsd).catch(() => {});
    log(r.version === undefined ? 'error' : 'version', { version: r.version?.id ?? null, costUsd: r.costUsd, maxUsd, ...(r.error ? { reason: r.error } : {}) });
    return r.version;
  })();
  deps.waitUntil?.(work);
  const version = await work;
  return version === undefined ? error(POSTING_ERROR, 500) : reply({ kind: 'version', file: version?.file ?? null });
}
