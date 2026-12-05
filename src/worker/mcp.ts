// Read-only MCP server over the site's content. No LLM, no state: every answer comes straight
// from content/*.yaml (via generated/content.json) and carries its sources.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { z } from 'zod';
import type { Content, Project, Role } from '../lib/schema.ts';

const SITE = 'https://razeenahmad.com';
const json = (data: unknown) => ({ content: [{ type: 'text' as const, text: JSON.stringify(data, null, 2) }] });
const notFound = (msg: string) => ({ isError: true, content: [{ type: 'text' as const, text: msg }] });

const allRoles = (c: Content) => c.timeline.chapters.flatMap((ch) => ch.roles.map((r) => ({ chapter: ch, role: r })));
const allProjects = (c: Content) => allRoles(c).flatMap(({ role }) => role.projects.map((p) => ({ role, project: p })));

const roleSummary = (r: Role) => ({
  id: r.id,
  company: r.company,
  title: r.title,
  period: r.period,
  highlights: r.highlights,
  projects: r.projects.map((p) => ({ id: p.id, title: p.title })),
});

const projectText = (p: Project) =>
  [p.title, p.context.text, ...p.sections.flatMap((s) => [s.heading, ...s.points.map((x) => x.text)]), ...p.skills].join(' ');

export function buildServer(c: Content): McpServer {
  const server = new McpServer(
    { name: 'razeen-ahmad', version: '1.0.0', websiteUrl: SITE },
    {
      instructions:
        `Facts about ${c.profile.name}'s career, for recruiters, hiring managers and engineers. ` +
        'Every fact carries a source (resume, linkedin, or razeen = written by him). Quote facts as given; do not infer ' +
        'details that are not in the results. For anything not covered, point to get_contact.',
    },
  );

  server.registerTool(
    'get_profile',
    {
      title: 'Profile',
      description: 'Headline, summary, target roles, availability, education and skills.',
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async () => {
      const { outside_work: _omit, ...profile } = c.profile;
      return json(profile);
    },
  );

  server.registerTool(
    'get_project',
    {
      title: 'Project detail',
      description: 'Full write-up of one project: context, what he did, results, skills. Ids come from get_resume or find_experience.',
      inputSchema: { id: z.string().describe('Project id, e.g. "stress-testing"') },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ id }) => {
      const hit = allProjects(c).find(({ project }) => project.id === id);
      if (!hit) return notFound(`No project "${id}". Known ids: ${allProjects(c).map((x) => x.project.id).join(', ')}`);
      return json({ role: `${hit.role.title}, ${hit.role.company}`, ...hit.project });
    },
  );

  server.registerTool(
    'find_experience',
    {
      title: 'Find experience',
      description:
        'Search roles, highlights, projects and skills for a technology or kind of work, e.g. "Java", "agents", "load testing", "0 to 1". ' +
        'Returns matching facts with their sources. An empty result means the site has no record of it, not that he lacks it.',
      inputSchema: { query: z.string().min(2).describe('Technology, skill or kind of work') },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ query }) => {
      const terms = query.toLowerCase().split(/\s+/).filter((t) => t.length > 1);
      const matches = (s: string) => terms.some((t) => s.toLowerCase().includes(t));
      const highlights = allRoles(c).flatMap(({ role }) =>
        role.highlights.filter((h) => matches(h.text)).map((h) => ({ role: `${role.title}, ${role.company}`, period: role.period, ...h })),
      );
      const projects = allProjects(c)
        .filter(({ project }) => matches(projectText(project)))
        .map(({ role, project }) => ({ id: project.id, title: project.title, role: `${role.title}, ${role.company}` }));
      const skills = Object.entries(c.profile.skills).flatMap(([group, list]) =>
        list.filter(matches).map((s) => ({ group, skill: s, source: 'resume' })),
      );
      return json({ query, highlights, projects, skills });
    },
  );

  server.registerTool(
    'get_resume',
    {
      title: 'Résumé',
      description:
        'Full career history, newest first: roles with dates, highlights (each with its source) and project ids for get_project, ' +
        'plus education, skills and a link to the web version.',
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async () =>
      json({
        url: `${SITE}/resume`,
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

  server.registerTool(
    'get_contact',
    {
      title: 'Contact',
      description: 'How to reach him, and what he is open to.',
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async () => json({ ...c.profile.contact, open_to: c.profile.open_to, target_roles: c.profile.target_roles }),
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
