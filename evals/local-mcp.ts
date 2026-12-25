// This checkout's MCP on this machine for one question: Claude Code reaches tools only over MCP, and this way the eval
// tests the code here without a preview running.
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Content } from '../src/lib/schema.ts';
import { handleMcp } from '../src/worker/mcp.ts';

/** Serves until `close`. Listens only on this machine, on a free port. */
export async function serveMcp(c: Content, now: Date): Promise<{ url: string; close: () => void }> {
  const server = createServer(async (req, res) => {
    try {
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(chunk as Buffer);
      const headers = Object.entries(req.headers).flatMap(([k, v]) => (v === undefined ? [] : [[k, String(v)] as [string, string]]));
      const body = chunks.length ? { body: Buffer.concat(chunks) } : {};
      const r = await handleMcp(new Request(`http://${req.headers.host}${req.url}`, { method: req.method, headers, ...body }), c, now);
      res.writeHead(r.status, Object.fromEntries(r.headers));
      res.end(Buffer.from(await r.arrayBuffer()));
    } catch {
      res.writeHead(500).end();
    }
  });
  await new Promise<void>((ok, fail) => server.once('error', fail).listen(0, '127.0.0.1', ok));
  const close = () => {
    server.close();
    server.closeAllConnections();
  };
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/mcp`, close };
}
