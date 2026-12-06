import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { handleMcp } from '../src/worker/mcp.ts';
import { route } from '../src/worker/index.ts';
import { TOOLS } from '../src/lib/tools.ts';

const content = JSON.parse(readFileSync(new URL('../generated/content.json', import.meta.url), 'utf8'));

async function rpc(method: string, params: Record<string, unknown> = {}) {
  const res = await handleMcp(
    new Request('https://razeenahmad.com/mcp', {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    }),
    content,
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
  it('lists five read-only tools', async () => {
    const { result } = await rpc('tools/list');
    expect(result.tools.map((t: any) => t.name).sort()).toEqual(
      ['find_experience', 'get_contact', 'get_profile', 'get_project', 'get_resume'],
    );
    for (const t of result.tools) expect(t.annotations.readOnlyHint).toBe(true);
  });
  it('get_resume matches the content, with sources and education', async () => {
    const { data } = await call('get_resume');
    expect(data.experience.length).toBe(content.timeline.chapters.length);
    expect(data.experience[0].roles[0].highlights).toEqual(content.timeline.chapters[0].roles[0].highlights);
    expect(data.education).toEqual(content.profile.education);
  });
  it('get_project returns a project and errors cleanly on an unknown id', async () => {
    expect((await call('get_project', { id: 'stress-testing' })).data.title).toMatch(/stress testing/i);
    const bad = await call('get_project', { id: 'nope' });
    expect(bad.isError).toBe(true);
    expect(bad.content[0].text).toMatch(/Known ids: .*stress-testing/);
  });
  it('find_experience returns sourced matches', async () => {
    const { data } = await call('find_experience', { query: 'agent' });
    expect(data.highlights.length).toBeGreaterThan(0);
    for (const h of data.highlights) expect(['resume', 'linkedin', 'razeen']).toContain(h.source);
    expect((await call('find_experience', { query: 'load testing' })).data.projects[0].id).toBe('stress-testing');
  });
  it('serves exactly the tools in the shared catalog, with its text', async () => {
    const { tools } = (await rpc('tools/list')).result;
    expect(tools.map((t: any) => t.name).sort()).toEqual(Object.keys(TOOLS).sort());
    for (const t of tools) expect(t.description).toBe(TOOLS[t.name as keyof typeof TOOLS].forAgents);
  });
  it('get_profile leaves out the personal outside-work line', async () => {
    expect((await call('get_profile')).data.outside_work).toBeUndefined();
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
