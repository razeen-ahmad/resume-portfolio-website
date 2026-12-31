// `npm run preview:subscription`: the site, /mcp and the chat at localhost:8787 as `npm run preview` runs them, but
// each question is answered on a subscription instead of the API (evals/as-chat.ts: Claude Code, or Codex for GPT, with the
// chat's instructions, format, model, effort and output cap, then the chat's own checks). Turnstile, the budget,
// Jev's topic check (with a key in .dev.vars) and the page run as on the site. Stops before the subscription would
// bill extra usage. Like the chat, it never logs a question's text. It sends the Worker each lookup as Claude Code
// makes it, then the result (src/lib/chat-stream.ts), so the page's wait shows them as on the site.
// `-- --port 8790` runs the site on another port, for when 8787 is taken.
// A posting pasted on /resume comes here too, at /resume, and is matched to a résumé version the same way.
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { ANSWER } from '../src/lib/chat-config.ts';
import type { AnswerResult } from '../src/lib/assistant.ts';
import { eventBytes, STREAM_TYPE } from '../src/lib/chat-stream.ts';
import { content } from '../src/lib/content.ts';
import { asChatResult, askAsChat, isOpenAI } from '../evals/as-chat.ts';
import { askWithCodex } from '../evals/codex.ts';
import { structuredWithClaudeCode, UsageLimitError } from '../evals/claude-code.ts';
import { PICK, PICK_INSTRUCTIONS, pickedVersion, pickPrompt, pickSchema, type PickResult } from '../src/lib/resume-pick.ts';

const PORT = 8788;
// Only this machine may ask: anything else on the network could otherwise spend Razeen's subscription.
const HOST = '127.0.0.1';

const reason = (e: unknown) => (e instanceof UsageLimitError ? 'subscription usage limit' : e instanceof Error ? e.message.slice(0, 80) : 'unexpected');

async function pick(body: string): Promise<PickResult> {
  const versions = content.resumes.versions;
  try {
    const { posting } = JSON.parse(body);
    const o = { model: PICK.model, effort: PICK.effort, timeoutMs: 60_000 };
    const data = isOpenAI(PICK.model)
      ? (await askWithCodex(pickPrompt(versions, posting), o, { system: PICK_INSTRUCTIONS, schema: pickSchema(versions) })).structured
      : (await structuredWithClaudeCode(PICK_INSTRUCTIONS, pickPrompt(versions, posting), pickSchema(versions), o)).data;
    return { version: pickedVersion(versions, data), costUsd: 0 };
  } catch (e) {
    return { costUsd: 0, error: reason(e) };
  }
}

const server = createServer(async (req, res) => {
  if (req.method !== 'POST') return void res.writeHead(405).end();
  let body = '';
  for await (const chunk of req) body += chunk;
  const started = Date.now();
  if (req.url === '/resume') {
    const picked = await pick(body);
    console.log(JSON.stringify({ subscription: { resume: picked.version?.id ?? null, ms: Date.now() - started, error: picked.error } }));
    return void res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(picked));
  }
  res.writeHead(200, { 'content-type': STREAM_TYPE });
  // The Worker closes this request when the visitor leaves: Claude Code is stopped then, as the chat stops Claude.
  const left = new AbortController();
  res.on('close', () => left.abort());
  let result: AnswerResult;
  try {
    const { question, history } = JSON.parse(body);
    const o = { model: ANSWER.model, effort: ANSWER.effort, maxTokens: ANSWER.maxTokens, timeoutMs: 180_000 };
    const onTool = (name: string, input: unknown) => res.write(eventBytes({ tool: { name, input } }));
    const { answer, finished } = await askAsChat(content, question, history, o, new Date(), onTool, left.signal);
    result = asChatResult(answer, finished);
  } catch (e) {
    const error = left.signal.aborted ? 'stopped: the visitor left' : reason(e);
    result = { kind: 'error', text: '', costUsd: 0, tokens: { input: 0, cacheRead: 0, cacheWrite: 0, output: 0, mostOutput: 0 }, calls: 0, tools: [], error };
  }
  console.log(JSON.stringify({ subscription: { kind: result.kind, ms: Date.now() - started, calls: result.calls, tools: result.tools, tokens: result.tokens, error: result.error } }));
  res.end(eventBytes({ result }));
});

server.listen(PORT, HOST, () => {
  // `npm run preview` with one more var: the Worker sends questions here.
  const worker = spawn('npm', ['run', 'preview', '--', '--var', `CHAT_SUBSCRIPTION_URL:http://${HOST}:${PORT}`, ...process.argv.slice(2)], { stdio: 'inherit', detached: true });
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
