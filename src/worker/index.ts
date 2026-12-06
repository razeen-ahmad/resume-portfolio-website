// Cloudflare Worker: MCP requests go to the MCP server; everything else is the static site.
import content from '../../generated/content.json';
import type { Content } from '../lib/schema.ts';
import { handleMcp } from './mcp.ts';

interface Env {
  ASSETS: { fetch(request: Request): Promise<Response> };
}

// The MCP endpoint is /mcp; the page explaining it is /mcp/. A person who opens /mcp in a browser
// is sent to the page, and a client configured with the trailing slash still reaches the server.
export function route(request: Request, env: Env): Promise<Response> | Response {
  const url = new URL(request.url);
  if (url.pathname !== '/mcp' && url.pathname !== '/mcp/') return env.ASSETS.fetch(request);
  const accept = request.headers.get('accept') ?? '';
  if (request.method === 'GET' || request.method === 'HEAD') {
    if (url.pathname === '/mcp/' && !accept.includes('text/event-stream')) return env.ASSETS.fetch(request);
    if (url.pathname === '/mcp' && accept.includes('text/html')) return Response.redirect(new URL('/mcp/', url).href, 302);
  }
  return handleMcp(request, content as Content);
}

export default { fetch: route };
