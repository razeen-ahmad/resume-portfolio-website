// Cloudflare Worker: /mcp goes to the MCP server, /api/chat to the site's chat, /api/resume to the résumé match;
// everything else is the static site.
import Anthropic from '@anthropic-ai/sdk';
import type { AnswerResult, OnTool } from '../lib/assistant.ts';
import { CHAT_PATH } from '../lib/chat-config.ts';
import type { ChatMessage } from '../lib/chat-request.ts';
import { readEvents } from '../lib/chat-stream.ts';
import { content } from '../lib/content.ts';
import { RESUME_PATH } from '../lib/resume-config.ts';
import type { PickResult } from '../lib/resume-pick.ts';
import { ChatBudget } from './budget.ts';
import { handleChat, type ChatEnv } from './chat.ts';
import { handleMcp } from './mcp.ts';
import { handleResume } from './resume.ts';

export { ChatBudget };

interface Env extends ChatEnv {
  ASSETS: { fetch(request: Request): Promise<Response> };
  CHAT_BUDGET?: DurableObjectNamespace<ChatBudget>;
  ANTHROPIC_API_KEY?: string;
  /** Set only by `npm run preview:subscription`, never in wrangler.jsonc: see localAnswers. */
  CHAT_SUBSCRIPTION_URL?: string;
}

const isLocal = (url: string | undefined): url is string => !!url && /^http:\/\/(localhost|127\.0\.0\.1):\d+\/?$/.test(url);

/**
 * Local testing on the Claude subscription: the Worker sends each question to scripts/chat-subscription.ts instead
 * of the API, and everything else runs as on the site. Only a localhost address is used, so a stray setting can't
 * send questions anywhere else.
 */
export function localAnswers(url: string | undefined) {
  if (!isLocal(url)) return undefined;
  return async (question: string, history: ChatMessage[], onTool?: OnTool, signal?: AbortSignal): Promise<AnswerResult> => {
    // A visitor who leaves closes this request too, and the bridge then stops Claude Code.
    const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ question, history }), signal });
    // Each lookup as Claude Code makes it, then the result (scripts/chat-subscription.ts).
    let result: AnswerResult | undefined;
    await readEvents(res.body!, (data) => {
      const e = data as { tool?: { name: string; input: unknown }; result?: AnswerResult };
      if (e.tool) onTool?.(e.tool.name, e.tool.input);
      if (e.result) result = e.result;
    });
    if (!result) throw new Error('the subscription bridge sent no answer');
    return result;
  };
}

/** The same for the résumé match: the bridge's /resume. */
export function localPicks(url: string | undefined) {
  if (!isLocal(url)) return undefined;
  return async (posting: string): Promise<PickResult> => {
    const res = await fetch(new URL('/resume', url), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ posting }) });
    return (await res.json()) as PickResult;
  };
}

// No retries: each call is counted against the budget exactly once. Calls stream, so the timeout is the wait for
// a reply to start; the output cap bounds how long one takes to write.
const claude = (env: Env) => (env.ANTHROPIC_API_KEY ? new Anthropic({ apiKey: env.ANTHROPIC_API_KEY, maxRetries: 0, timeout: 45_000 }) : null);

function resume(request: Request, env: Env, ctx?: ExecutionContext): Promise<Response> | Response {
  if (!env.CHAT_BUDGET) return Response.json({ error: 'The résumé match is not configured.' }, { status: 503 });
  return handleResume(request, env, {
    versions: content.resumes.versions,
    ledger: env.CHAT_BUDGET.getByName('total'), // the chat's ledger: one cap for all spend
    claude: claude(env),
    pick: localPicks(env.CHAT_SUBSCRIPTION_URL),
    fetch: (input, init) => fetch(input, init),
    log: (entry) => console.log(JSON.stringify({ resume: entry })),
    ...(ctx ? { waitUntil: (work: Promise<unknown>) => ctx.waitUntil(work) } : {}),
  });
}

function chat(request: Request, env: Env, ctx?: ExecutionContext): Promise<Response> | Response {
  if (!env.CHAT_BUDGET) return Response.json({ error: 'The chat is not configured.' }, { status: 503 });
  return handleChat(request, env, {
    content,
    ledger: env.CHAT_BUDGET.getByName('total'), // one ledger for all spend
    claude: claude(env),
    answer: localAnswers(env.CHAT_SUBSCRIPTION_URL),
    fetch: (input, init) => fetch(input, init),
    now: new Date(),
    log: (entry) => console.log(JSON.stringify({ chat: entry })),
    ...(ctx ? { waitUntil: (work: Promise<unknown>) => ctx.waitUntil(work) } : {}),
  });
}

// The MCP endpoint is /mcp; the page explaining it is /mcp/. A person who opens /mcp in a browser
// is sent to the page, and a client configured with the trailing slash still reaches the server.
export function route(request: Request, env: Env, ctx?: ExecutionContext): Promise<Response> | Response {
  const url = new URL(request.url);
  if (url.pathname === CHAT_PATH) return chat(request, env, ctx);
  if (url.pathname === RESUME_PATH) return resume(request, env, ctx);
  if (url.pathname.startsWith('/api/')) return Response.json({ error: 'Not found' }, { status: 404 });
  if (url.pathname !== '/mcp' && url.pathname !== '/mcp/') return env.ASSETS.fetch(request);
  const accept = request.headers.get('accept') ?? '';
  if (request.method === 'GET' || request.method === 'HEAD') {
    if (url.pathname === '/mcp/' && !accept.includes('text/event-stream')) return env.ASSETS.fetch(request);
    if (url.pathname === '/mcp' && accept.includes('text/html')) return Response.redirect(new URL('/mcp/', url).href, 302);
  }
  return handleMcp(request, content);
}

export default { fetch: route };
