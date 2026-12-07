// Cloudflare Worker: /mcp goes to the MCP server, /api/chat to the site's chat; everything else is
// the static site.
import Anthropic from '@anthropic-ai/sdk';
import { CHAT_PATH } from '../lib/chat-config.ts';
import { content } from '../lib/content.ts';
import { ChatBudget } from './budget.ts';
import { handleChat, type ChatEnv } from './chat.ts';
import { handleMcp } from './mcp.ts';

export { ChatBudget };

interface Env extends ChatEnv {
  ASSETS: { fetch(request: Request): Promise<Response> };
  CHAT_BUDGET?: DurableObjectNamespace<ChatBudget>;
  ANTHROPIC_API_KEY?: string;
}

function chat(request: Request, env: Env): Promise<Response> | Response {
  if (!env.CHAT_BUDGET) return Response.json({ error: 'The chat is not configured.' }, { status: 503 });
  return handleChat(request, env, {
    content,
    ledger: env.CHAT_BUDGET.getByName('total'), // one ledger for all spend
    // No retries: each call is counted against the budget exactly once.
    claude: env.ANTHROPIC_API_KEY ? new Anthropic({ apiKey: env.ANTHROPIC_API_KEY, maxRetries: 0, timeout: 45_000 }) : null,
    fetch: (input, init) => fetch(input, init),
    now: new Date(),
    log: (entry) => console.log(JSON.stringify({ chat: entry })),
  });
}

// The MCP endpoint is /mcp; the page explaining it is /mcp/. A person who opens /mcp in a browser
// is sent to the page, and a client configured with the trailing slash still reaches the server.
export function route(request: Request, env: Env): Promise<Response> | Response {
  const url = new URL(request.url);
  if (url.pathname === CHAT_PATH) return chat(request, env);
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
