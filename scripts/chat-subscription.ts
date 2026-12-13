// `npm run preview:subscription`: the site, /mcp and the chat at localhost:8787 as `npm run preview` runs them, but
// each question is answered on the Claude subscription instead of the API (evals/as-chat.ts: Claude Code with the
// chat's instructions, format, model, effort and output cap, then the chat's own checks). Turnstile, the budget,
// Jev's topic check (with a key in .dev.vars) and the page run as on the site. Stops before the subscription would
// bill extra usage. Like the chat, it never logs a question's text. It sends the Worker each lookup as Claude Code
// makes it, then the result (src/lib/chat-stream.ts), so the page's wait shows them as on the site.
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { ANSWER } from '../src/lib/chat-config.ts';
import type { AnswerResult } from '../src/lib/assistant.ts';
import { eventBytes, STREAM_TYPE } from '../src/lib/chat-stream.ts';
import { content } from '../src/lib/content.ts';
import { asChatResult, askAsChat } from '../evals/as-chat.ts';
import { UsageLimitError } from '../evals/claude-code.ts';

const PORT = 8788;
// Only this machine may ask: anything else on the network could otherwise spend Razeen's subscription.
const HOST = '127.0.0.1';
const MCP_URL = 'http://localhost:8787/mcp'; // the local Worker's MCP: this checkout's content

const server = createServer(async (req, res) => {
  if (req.method !== 'POST') return void res.writeHead(405).end();
  let body = '';
  for await (const chunk of req) body += chunk;
  const started = Date.now();
  res.writeHead(200, { 'content-type': STREAM_TYPE });
  // The Worker closes this request when the visitor leaves: Claude Code is stopped then, as the chat stops Claude.
  const left = new AbortController();
  res.on('close', () => left.abort());
  let result: AnswerResult;
  try {
    const { question, history } = JSON.parse(body);
    const o = { model: ANSWER.model, effort: ANSWER.effort, mcpUrl: MCP_URL, maxTokens: ANSWER.maxTokens, timeoutMs: 180_000 };
    const onTool = (name: string, input: unknown) => res.write(eventBytes({ tool: { name, input } }));
    const { answer, finished } = await askAsChat(content, question, history, o, new Date(), onTool, left.signal);
    result = asChatResult(answer, finished);
  } catch (e) {
    const error = left.signal.aborted ? 'stopped: the visitor left' : e instanceof UsageLimitError ? 'subscription usage limit' : e instanceof Error ? e.message.slice(0, 80) : 'unexpected';
    result = { kind: 'error', text: '', costUsd: 0, tokens: { input: 0, cacheRead: 0, cacheWrite: 0, output: 0, mostOutput: 0 }, calls: 0, tools: [], error };
  }
  console.log(JSON.stringify({ subscription: { kind: result.kind, ms: Date.now() - started, calls: result.calls, tools: result.tools, tokens: result.tokens, error: result.error } }));
  res.end(eventBytes({ result }));
});

server.listen(PORT, HOST, () => {
  // `npm run preview` with one more var: the Worker sends questions here.
  const worker = spawn('npm', ['run', 'preview', '--', '--var', `CHAT_SUBSCRIPTION_URL:http://${HOST}:${PORT}`], { stdio: 'inherit', detached: true });
  const stop = () => {
    try {
      process.kill(-worker.pid!); // npm, its shell and wrangler
    } catch {}
    process.exit();
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  worker.on('exit', () => process.exit());
});
