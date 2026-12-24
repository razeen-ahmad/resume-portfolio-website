// Read-only MCP server over the site's content. No LLM, no state: every answer comes straight
// from content/*.yaml (via generated/content.json) and carries its sources. Tool text lives in
// src/lib/tools.ts; what each tool returns lives in src/lib/tool-results.ts, shared with the site's chat.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import type { Content } from '../lib/schema.ts';
import { SITE_URL } from '../lib/config.ts';
import { TOOL_INPUTS, toolResult, toolText } from '../lib/tool-results.ts';
import { serverInstructions, TOOLS, type ToolName } from '../lib/tools.ts';

const meta = (name: ToolName) => ({
  title: TOOLS[name].title,
  description: TOOLS[name].forAgents,
  annotations: { readOnlyHint: true, openWorldHint: false },
});

// `now` is the moment of the request: durations of current roles count up to its month.
export function buildServer(c: Content, now: Date): McpServer {
  const server = new McpServer({ name: 'razeen-ahmad', version: '1.0.0', websiteUrl: SITE_URL }, { instructions: serverInstructions(c.profile.name) });
  const reply = (name: ToolName, input: Record<string, unknown> = {}) => {
    const r = toolResult(c, name, input, now);
    return 'error' in r
      ? { isError: true, content: [{ type: 'text' as const, text: toolText(r) }] }
      : { content: [{ type: 'text' as const, text: toolText(r) }] };
  };

  server.registerTool('get_profile', meta('get_profile'), async () => reply('get_profile'));
  server.registerTool('get_project', { ...meta('get_project'), inputSchema: TOOL_INPUTS.get_project }, async (input) => reply('get_project', input));
  server.registerTool('find_experience', { ...meta('find_experience'), inputSchema: TOOL_INPUTS.find_experience }, async (input) =>
    reply('find_experience', input),
  );
  server.registerTool('match_requirements', { ...meta('match_requirements'), inputSchema: TOOL_INPUTS.match_requirements }, async (input) =>
    reply('match_requirements', input),
  );
  server.registerTool('get_resume', meta('get_resume'), async () => reply('get_resume'));
  server.registerTool('get_contact', meta('get_contact'), async () => reply('get_contact'));

  return server;
}

// Stateless: a fresh server and transport per request, JSON responses, no sessions to store.
export async function handleMcp(request: Request, c: Content, now = new Date()): Promise<Response> {
  if (request.method !== 'POST') {
    return new Response(JSON.stringify({ jsonrpc: '2.0', error: { code: -32000, message: 'Method not allowed. POST MCP requests here.' }, id: null }), {
      status: 405,
      headers: { 'content-type': 'application/json', allow: 'POST' },
    });
  }
  const server = buildServer(c, now);
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  await server.connect(transport);
  return transport.handleRequest(request);
}
