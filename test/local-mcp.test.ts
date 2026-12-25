// The MCP the eval serves on this machine for one question (evals/local-mcp.ts).
import { expect, it } from 'vitest';
import { content } from '../src/lib/content.ts';
import { toolResult, toolText } from '../src/lib/tool-results.ts';
import { serveMcp } from '../evals/local-mcp.ts';

const NOW = new Date('2026-12-23T12:00:00Z');

it("serves this checkout's tools until it is closed", async () => {
  const input = { requirements: [{ ask: 'Distributed backend services', also: [] }] };
  const call = () =>
    fetch(mcp.url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'match_requirements', arguments: input } }),
    });
  const mcp = await serveMcp(content, NOW);
  try {
    const { result } = (await (await call()).json()) as { result: { content: { text: string }[] } };
    expect(result.content[0].text).toBe(toolText(toolResult(content, 'match_requirements', input, NOW)));
  } finally {
    mcp.close();
  }
  await expect(call()).rejects.toThrow();
});
