import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { handleMcp } from '../src/worker/mcp.ts';
import { route } from '../src/worker/index.ts';
import { NO_MATCH_NOTE, TOOLS, undatedNote } from '../src/lib/tools.ts';

const content = JSON.parse(readFileSync(new URL('../generated/content.json', import.meta.url), 'utf8'));
const NOW = new Date('2026-12-06T12:00:00Z');

async function rpc(method: string, params: Record<string, unknown> = {}) {
  const res = await handleMcp(
    new Request('https://razeenahmad.com/mcp', {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    }),
    content,
    NOW,
  );
  expect(res.status).toBe(200);
  return (await res.json()) as any;
}
const call = async (name: string, args: Record<string, unknown> = {}) => {
  const r = await rpc('tools/call', { name, arguments: args });
  return { ...r.result, data: r.result.isError ? undefined : JSON.parse(r.result.content[0].text) };
};

describe('MCP server', () => {
  it('initializes', async () => {
    const r = await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } });
    expect(r.result.serverInfo.name).toBe('razeen-ahmad');
    expect(r.result.instructions).toMatch(/source/);
  });
  it('lists six read-only tools', async () => {
    const { result } = await rpc('tools/list');
    expect(result.tools.map((t: any) => t.name).sort()).toEqual(
      ['find_experience', 'get_contact', 'get_profile', 'get_project', 'get_resume', 'match_requirements'],
    );
    for (const t of result.tools) expect(t.annotations.readOnlyHint).toBe(true);
  });
  it('get_resume matches the content, with sources and education', async () => {
    const { data } = await call('get_resume');
    expect(data.experience.length).toBe(content.timeline.chapters.length);
    expect(data.experience[0].roles[0].highlights).toEqual(content.timeline.chapters[0].roles[0].highlights);
    expect(data.education).toEqual(content.profile.education);
  });
  it('get_resume gives computed durations and the full-time total', async () => {
    const { data } = await call('get_resume');
    const roles = data.experience.flatMap((g: any) => g.roles);
    expect(Object.fromEntries(roles.map((r: any) => [r.id, r.duration]))).toMatchObject({
      'amazon-sde2': '9 months',
      'amazon-sde1': '2 years 4 months',
      'att-tdp': '5 months',
    });
    for (const id of ['amazon-intern', 'usbank', 'carlson-funds']) {
      expect(roles.find((r: any) => r.id === id)).not.toHaveProperty('duration');
      expect(roles.find((r: any) => r.id === id).type).toBe('internship');
    }
    expect(data.full_time_experience).toMatchObject({ total: '3 years 5 months', as_of: 'Dec 2026' });
    // Time at each employer, counted once across its roles: Jan 2024 to Dec 2026 at Amazon is 36 months.
    expect(data.experience.map((g: any) => [g.group, g.duration])).toEqual([
      ['Amazon payments', '3 years'],
      ['AT&T', '5 months'],
      ['Early experience', undefined],
      // His own project, undated: not a job, and not in the full-time total.
      ['Projects', undefined],
    ]);
    expect(data.experience[0].period).toEqual({ start: '2024-01' });
    expect(data.durations_as_of).toBe('Dec 2026');
  });
  it('get_profile and find_experience carry the same durations', async () => {
    expect((await call('get_profile')).data.full_time_experience.total).toBe('3 years 5 months');
    const { data } = await call('find_experience', { query: 'agent' });
    expect(data.durations_as_of).toBe('Dec 2026');
    expect(data.highlights.find((h: any) => h.role === 'Software Development Engineer II, Amazon').duration).toBe('9 months');
  });
  it('serves each skill with where it is used, and says what an empty list means', async () => {
    for (const tool of ['get_resume', 'get_profile']) {
      const { skills } = (await call(tool)).data;
      expect(skills.note).toMatch(/not that he hasn't used it/);
      const langs = Object.fromEntries(skills.groups.Languages.map((s: any) => [s.skill, s.used_in.length]));
      expect(langs).toEqual({ Java: 3, Python: 2, TypeScript: 2 });
    }
    const { data } = await call('find_experience', { query: 'Python' });
    expect(data.skills[0]).toMatchObject({ skill: 'Python', source: 'resume' });
    expect(data.skills[0].used_in).toHaveLength(2);
    expect((await call('find_experience', { query: 'AWS' })).data.skills.map((s: any) => s.skill)).toContain('ECS');
  });
  it('get_project returns a project and errors cleanly on an unknown id', async () => {
    expect((await call('get_project', { id: 'stress-testing' })).data.title).toMatch(/stress testing/i);
    const bad = await call('get_project', { id: 'nope' });
    expect(bad.isError).toBe(true);
    expect(bad.content[0].text).toMatch(/Known ids: .*stress-testing/);
  });
  it('match_requirements gives each requirement its best facts, and each fact\'s text once', async () => {
    const { data } = await call('match_requirements', {
      requirements: [{ ask: 'load testing', also: [] }, { ask: 'AI-assisted development', also: ['AI coding tools', 'Kiro'] }, { ask: 'Kafka streams', also: [] }],
    });
    expect(data.note).toMatch(/possible matches, not proof/);
    expect(data.requirements.map((r: any) => r.ask)).toEqual(['load testing', 'AI-assisted development', 'Kafka streams']);
    expect(data.requirements[0].facts.some((id: string) => id.startsWith('stress-testing'))).toBe(true);
    expect(data.requirements[1].facts).toContain('rules-platform-decision-ai-first');
    expect(data.requirements[2].facts).toEqual([]);
    for (const r of data.requirements) for (const id of r.facts) expect(data.facts[id].text.length).toBeGreaterThan(0);
  });
  it('find_experience returns sourced matches', async () => {
    const { data } = await call('find_experience', { query: 'agent' });
    expect(data.highlights.length).toBeGreaterThan(0);
    for (const h of data.highlights) expect(['resume', 'linkedin', 'razeen']).toContain(h.source);
    expect((await call('find_experience', { query: 'load testing' })).data.projects[0].id).toBe('stress-testing');
    expect(data.next).toBeUndefined();
  });
  it('gives a role with no dates of its own the dates of its block, saying so, so no year is guessed', async () => {
    const early = (await call('get_resume')).data.experience.find((e: any) => e.id === 'early');
    for (const r of early.roles) expect(r.dates).toBe(undatedNote('Early experience', '2020 – 2022'));
    const dated = (await call('get_resume')).data.experience[0].roles[0];
    expect(dated.dates).toBeUndefined();
    const [h] = (await call('find_experience', { query: 'trading strategies' })).data.highlights;
    expect(h).toMatchObject({ role_id: 'carlson-funds', dates: undatedNote('Early experience', '2020 – 2022') });
  });
  it('find_experience says to read the résumé when no line uses the words, since it may say them differently', async () => {
    const { data } = await call('find_experience', { query: 'Kafka streams' });
    expect([data.highlights, data.projects, data.skills]).toEqual([[], [], []]);
    expect(data.next).toBe(NO_MATCH_NOTE);
    expect(TOOLS.find_experience.forAgents).toMatch(/matches words, not meaning/);
  });
  it('serves exactly the tools in the shared catalog, with its text', async () => {
    const { tools } = (await rpc('tools/list')).result;
    expect(tools.map((t: any) => t.name).sort()).toEqual(Object.keys(TOOLS).sort());
    for (const t of tools) expect(t.description).toBe(TOOLS[t.name as keyof typeof TOOLS].forAgents);
  });
  it('get_profile leaves out the personal outside-work line', async () => {
    expect((await call('get_profile')).data.outside_work).toBeUndefined();
  });
  it('gives every fact the id an answer cites it by', async () => {
    const profile = (await call('get_profile')).data;
    expect(profile.headline).toEqual({ id: 'headline', text: content.profile.headline });
    expect(profile.open_to.id).toBe('location');
    expect(profile.contact).toMatchObject({ id: 'contact', email: content.profile.contact.email });
    expect(profile.summary[0].id).toBe('summary-amazon');
    expect((await call('get_contact')).data).toMatchObject({ id: 'contact', looking_for: { id: 'looking-for' }, open_to: { id: 'location' } });
    const project = (await call('get_project', { id: 'stress-testing' })).data;
    expect(project.context.id).toBe('stress-testing-context');
    expect(project.sections[0].points[0].id).toBe('stress-testing-platform-choice');
    // The résumé line it expands, with its text, so the headline result travels with the write-up (Razeen, 2026-12-21).
    const sde2 = content.timeline.chapters[0].roles[0];
    expect((await call('get_project', { id: 'meta-agent' })).data.resume_line).toEqual({
      id: 'sde2-meta-agent',
      text: sde2.highlights.find((h: { id: string }) => h.id === 'sde2-meta-agent')!.text,
    });
    expect((await call('get_project', { id: 'resilience-audit' })).data.resume_line.id).toBe('sde2-stress-testing');
    const resume = (await call('get_resume')).data;
    expect(resume.experience[0].roles[0].highlights[0].id).toBe('sde2-rules-engine');
    expect(resume.education.map((e: { id: string }) => e.id)).toEqual(['education-cs', 'education-finance']);
    expect((await call('find_experience', { query: 'JDK 17' })).data.highlights[0].id).toBe('sde1-jdk17-migration');
  });
  it('refuses GET with 405', async () => {
    const res = await handleMcp(new Request('https://razeenahmad.com/mcp'), content);
    expect(res.status).toBe(405);
  });
});

describe('routing', () => {
  const env = { ASSETS: { fetch: async () => new Response('<html>page</html>', { headers: { 'content-type': 'text/html' } }) } };
  const browser = { accept: 'text/html,application/xhtml+xml' };
  it('sends a browser on /mcp to the explainer page', async () => {
    const res = await route(new Request('https://razeenahmad.com/mcp', { headers: browser }), env);
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('https://razeenahmad.com/mcp/');
  });
  it('serves the page to a browser on /mcp/', async () => {
    const res = await route(new Request('https://razeenahmad.com/mcp/', { headers: browser }), env);
    expect(await res.text()).toContain('page');
  });
  it('serves the page on /mcp/ to link previews that accept anything', async () => {
    const res = await route(new Request('https://razeenahmad.com/mcp/', { headers: { accept: '*/*' } }), env);
    expect(await res.text()).toContain('page');
  });
  it('answers MCP clients on /mcp/ too', async () => {
    const res = await route(
      new Request('https://razeenahmad.com/mcp/', {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }),
      }),
      env,
    );
    expect(res.status).toBe(200);
    expect(((await res.json()) as any).result.tools.length).toBeGreaterThan(0);
  });
});

describe('a chat question', () => {
  const settings = { ASSETS: { fetch: async () => new Response('page') }, CHAT_BUDGET: { getByName: () => ({}) } };
  const asked: Request[] = [];
  const CHAT_RUNNER = { newUniqueId: () => 'one', get: () => ({ fetch: async (r: Request) => (asked.push(r), new Response('ran')) }) };
  const send = (method: string) => route(new Request('https://razeenahmad.com/api/chat', { method, ...(method === 'POST' ? { body: '{}' } : {}) }), { ...settings, CHAT_RUNNER } as never);
  it('runs in its own object, for the CPU time; reading the settings does not', async () => {
    expect(await (await send('POST')).text()).toBe('ran');
    await send('GET');
    expect(asked).toHaveLength(1);
  });
});
