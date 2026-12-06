// Read-only MCP server over the site's content. No LLM, no state: every answer comes straight
// from content/*.yaml (via generated/content.json) and carries its sources. Tool text lives in
// src/lib/tools.ts; lookups and search live in src/lib/content.ts and src/lib/search.ts.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { z } from 'zod';
import type { Content, Role } from '../lib/schema.ts';
import { SITE_URL } from '../lib/config.ts';
import { allProjects, findProject, roleLabel } from '../lib/content.ts';
import { searchExperience } from '../lib/search.ts';
import { TOOLS, type ToolName } from '../lib/tools.ts';

const json = (data: unknown) => ({ content: [{ type: 'text' as const, text: JSON.stringify(data, null, 2) }] });
const notFound = (msg: string) => ({ isError: true, content: [{ type: 'text' as const, text: msg }] });
const meta = (name: ToolName) => ({
  title: TOOLS[name].title,
  description: TOOLS[name].forAgents,
  annotations: { readOnlyHint: true, openWorldHint: false },
});

const roleSummary = (r: Role) => ({
  id: r.id,
  company: r.company,
  title: r.title,
  period: r.period,
  highlights: r.highlights,
  projects: r.projects.map((p) => ({ id: p.id, title: p.title })),
});

export function buildServer(c: Content): McpServer {
  const server = new McpServer(
    { name: 'razeen-ahmad', version: '1.0.0', websiteUrl: SITE_URL },
    {
      instructions:
        `Facts about ${c.profile.name}'s career, for recruiters, hiring managers and engineers. ` +
        'Every fact carries a source (resume, linkedin, or razeen = written by him). Quote facts as given; do not infer ' +
        'details that are not in the results. For anything not covered, point to get_contact.',
    },
  );

  server.registerTool('get_profile', meta('get_profile'), async () => {
    const { outside_work: _omit, ...profile } = c.profile;
    return json(profile);
  });

  server.registerTool(
    'get_project',
    { ...meta('get_project'), inputSchema: { id: z.string().describe('Project id, e.g. "stress-testing"') } },
    async ({ id }) => {
      const hit = findProject(c, id);
      if (!hit) return notFound(`No project "${id}". Known ids: ${allProjects(c).map((x) => x.project.id).join(', ')}`);
      return json({ role: roleLabel(hit.role), ...hit.project });
    },
  );

  server.registerTool(
    'find_experience',
    { ...meta('find_experience'), inputSchema: { query: z.string().min(2).describe('Technology, skill or kind of work') } },
    async ({ query }) => json({ query, ...searchExperience(c, query) }),
  );

  server.registerTool('get_resume', meta('get_resume'), async () =>
    json({
      url: `${SITE_URL}/resume`,
      name: c.profile.name,
      experience: c.timeline.chapters.map((ch) => ({
        group: ch.title,
        ...(ch.period ? { period: ch.period } : {}),
        ...(ch.summary ? { summary: ch.summary } : {}),
        roles: ch.roles.map(roleSummary),
      })),
      education: c.profile.education,
      skills: c.profile.skills,
    }),
  );

  server.registerTool('get_contact', meta('get_contact'), async () =>
    json({ ...c.profile.contact, open_to: c.profile.open_to, target_roles: c.profile.target_roles }),
  );

  return server;
}

// Stateless: a fresh server and transport per request, JSON responses, no sessions to store.
export async function handleMcp(request: Request, c: Content): Promise<Response> {
  if (request.method !== 'POST') {
    return new Response(JSON.stringify({ jsonrpc: '2.0', error: { code: -32000, message: 'Method not allowed. POST MCP requests here.' }, id: null }), {
      status: 405,
      headers: { 'content-type': 'application/json', allow: 'POST' },
    });
  }
  const server = buildServer(c);
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  await server.connect(transport);
  return transport.handleRequest(request);
}
