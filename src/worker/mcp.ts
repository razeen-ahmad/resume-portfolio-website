// Read-only MCP server over the site's content. No LLM, no state: every answer comes straight
// from content/*.yaml (via generated/content.json) and carries its sources. Tool text lives in
// src/lib/tools.ts; lookups, skills and search live in src/lib/lookups.ts, skills.ts and search.ts.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { z } from 'zod';
import type { Content, Role } from '../lib/schema.ts';
import { SITE_URL } from '../lib/config.ts';
import { allProjects, chapterDates, findProject, fullTimeExperience, roleDuration, roleLabel } from '../lib/lookups.ts';
import { monthOf } from '../lib/dates.ts';
import { searchExperience } from '../lib/search.ts';
import { SKILLS_NOTE, skillsView } from '../lib/skills.ts';
import { TOOLS, type ToolName } from '../lib/tools.ts';

const json = (data: unknown) => ({ content: [{ type: 'text' as const, text: JSON.stringify(data, null, 2) }] });
const notFound = (msg: string) => ({ isError: true, content: [{ type: 'text' as const, text: msg }] });
const meta = (name: ToolName) => ({
  title: TOOLS[name].title,
  description: TOOLS[name].forAgents,
  annotations: { readOnlyHint: true, openWorldHint: false },
});

const roleSummary = (r: Role, now: Date) => ({
  id: r.id,
  company: r.company,
  title: r.title,
  type: r.type,
  period: r.period,
  duration: roleDuration(r, now),
  highlights: r.highlights,
  projects: r.projects.map((p) => ({ id: p.id, title: p.title })),
});

// `now` is the moment of the request: durations of current roles count up to its month.
export function buildServer(c: Content, now: Date): McpServer {
  const server = new McpServer(
    { name: 'razeen-ahmad', version: '1.0.0', websiteUrl: SITE_URL },
    {
      instructions:
        `Facts about ${c.profile.name}'s career, for recruiters, hiring managers and engineers. ` +
        'Every fact carries a source (resume, linkedin, or razeen = written by him). Quote facts as given; do not infer ' +
        'details that are not in the results. Durations and the full-time total are computed from the dates: quote them ' +
        'rather than counting. For anything not covered, point to get_contact.',
    },
  );

  server.registerTool('get_profile', meta('get_profile'), async () => {
    const { outside_work: _omit, ...profile } = c.profile;
    return json({ ...profile, skills: skillsView(c), full_time_experience: fullTimeExperience(c, now) });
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
    async ({ query }) => json({ query, durations_as_of: monthOf(now), skills_note: SKILLS_NOTE, ...searchExperience(c, query, now) }),
  );

  server.registerTool('get_resume', meta('get_resume'), async () =>
    json({
      url: `${SITE_URL}/resume`,
      name: c.profile.name,
      full_time_experience: fullTimeExperience(c, now),
      durations_as_of: monthOf(now),
      experience: c.timeline.chapters.map((ch) => {
        const dates = chapterDates(ch, now);
        return {
          group: ch.title,
          period: ch.period ?? dates?.period,
          duration: dates?.duration,
          ...(ch.summary ? { summary: ch.summary } : {}),
          roles: ch.roles.map((r) => roleSummary(r, now)),
        };
      }),
      education: c.profile.education,
      skills: skillsView(c),
    }),
  );

  server.registerTool('get_contact', meta('get_contact'), async () =>
    json({ ...c.profile.contact, looking_for: c.profile.looking_for, open_to: c.profile.open_to }),
  );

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
