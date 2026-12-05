// Cloudflare Worker: /mcp goes to the MCP server; everything else is the static site.
import content from '../../generated/content.json';
import type { Content } from '../lib/schema.ts';
import { handleMcp } from './mcp.ts';

interface Env {
  ASSETS: { fetch(request: Request): Promise<Response> };
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === '/mcp') return handleMcp(request, content as Content);
    return env.ASSETS.fetch(request);
  },
};
