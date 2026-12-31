// Asks as the site's chat on a ChatGPT subscription, through headless Codex (`codex exec`): what claude-code.ts does for
// Claude, for OpenAI's models. Every call is a fresh session in an empty folder with none of Razeen's setup loaded: no
// config, AGENTS.md, skills or memories, and Codex's own tools off. It gets the chat's instructions in place of
// Codex's, and only the site's MCP server. Not the same as the API: Codex has no cap on what one call writes, runs one
// lookup at a time, and may add text of its own around the prompt.
import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { OnTool } from '../src/lib/assistant.ts';
import { costUsd } from '../src/lib/cost.ts';
import { TOOLS } from '../src/lib/tools.ts';
import type { Answer, AskOptions, ToolCall } from './answer.ts';
import { UsageLimitError } from './claude-code.ts';

const SERVER = 'razeenahmad';
/** Codex cuts a tool's output at 10,000 tokens by default. The chat's own cap is on bytes over the whole question. */
const TOOL_OUTPUT_TOKENS = 60_000;
const OFF = [
  'shell_tool', 'shell_snapshot', 'apps', 'plugins', 'remote_plugin', 'browser_use', 'browser_use_external', 'in_app_browser', 'computer_use', 'image_generation',
  'goals', 'hooks', 'multi_agent', 'tool_suggest', 'sleep_tool', 'skill_mcp_dependency_install', 'model_catalog_in_context', 'model_catalog_lookup', 'code_mode_host',
];

// Loose on purpose, as in claude-code.ts: only the fields read below matter.
export type CodexEvent = { type: string } & Record<string, any>;

export const codexVersion = (): string => {
  try {
    return execFileSync('codex', ['--version'], { encoding: 'utf8' }).trim().split(' ').at(-1)!;
  } catch {
    return 'unknown';
  }
};

// An API key in the environment could move Codex from the subscription onto the API, billed.
const cleanEnv = () => Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(OPENAI_|CODEX_API_KEY$|CODEX_ACCESS_TOKEN$)/.test(k)));

const isLookup = (e: CodexEvent) => e.item?.type === 'mcp_tool_call' && e.item.server === SERVER;

/** Builds an Answer from one session's events. Pure, so it is unit-tested on recorded events. */
export function answerFromCodex(events: CodexEvent[], model: string, latencyMs: number): Answer {
  const failed = events.find((e) => e.type === 'turn.failed') ?? events.find((e) => e.type === 'error');
  const done = events.findLast((e) => e.type === 'turn.completed');
  if (!done) {
    const why = String(failed?.error?.message ?? failed?.message ?? 'no result');
    if (/usage limit|rate limit|quota|credits/i.test(why)) throw new UsageLimitError('the ChatGPT subscription is at its limit');
    throw new Error(`codex failed: ${why.slice(0, 200)}`);
  }
  // A lookup that starts after another has finished is a new round; those started together share one.
  let round = -1;
  let finished = true;
  const toolCalls: ToolCall[] = [];
  for (const e of events.filter(isLookup)) {
    if (e.type === 'item.started') {
      if (finished) round++;
      finished = false;
    } else if (e.type === 'item.completed') {
      finished = true;
      toolCalls.push({ name: e.item.tool, input: e.item.arguments, isError: Boolean(e.item.error || e.item.result?.isError || e.item.status === 'failed'), round });
    }
  }
  const text = String(events.findLast((e) => e.type === 'item.completed' && e.item?.type === 'agent_message')?.item.text ?? '');
  const u = done.usage;
  const read = u.cached_input_tokens ?? 0;
  const written = u.cache_write_input_tokens ?? 0;
  const usage = { input_tokens: u.input_tokens - read - written, cache_read_input_tokens: read, cache_creation_input_tokens: written, output_tokens: u.output_tokens };
  let structured: unknown;
  try {
    structured = JSON.parse(text);
  } catch {} // the caller treats a missing answer as an error
  return {
    text,
    toolCalls,
    model, // the one asked for: Codex doesn't say which model served it
    stopReason: 'end_turn',
    usage,
    latencyMs,
    costUsd: costUsd(model, usage) ?? undefined, // what the API would charge; the subscription doesn't bill it
    trace: events,
    ...(structured === undefined ? {} : { structured }),
  };
}

/** With no `mcpUrl` it gets no tools, as the résumé match needs. */
export async function askWithCodex(prompt: string, o: Omit<AskOptions, 'mcpUrl' | 'maxTokens'> & { mcpUrl?: string }, chat: { system: string; schema: object; onTool?: OnTool; signal?: AbortSignal }): Promise<Answer> {
  const setup = mkdtempSync(join(tmpdir(), 'razeen-codex-setup-'));
  const work = mkdtempSync(join(tmpdir(), 'razeen-codex-'));
  const system = join(setup, 'instructions.md');
  const schema = join(setup, 'schema.json');
  writeFileSync(system, chat.system);
  writeFileSync(schema, JSON.stringify(chat.schema));
  const mcp = `mcp_servers.${SERVER}`;
  const config = [
    `model_instructions_file=${JSON.stringify(system)}`, 'project_doc_max_bytes=0', 'skills.include_instructions=false', 'approval_policy="never"',
    ...(o.mcpUrl ? [
      `${mcp}.url=${JSON.stringify(o.mcpUrl)}`, `${mcp}.required=true`, `${mcp}.default_tools_approval_mode="approve"`,
      `${mcp}.omit_tools_from=["code_mode","deferred"]`, // called directly, as in the chat, not from scripts Codex writes
      ...Object.keys(TOOLS).map((t) => `${mcp}.tools.${t}.output_token_limit=${TOOL_OUTPUT_TOKENS}`),
    ] : []),
  ];
  const args = [
    'exec', '--json', '--ephemeral', '--ignore-user-config', '--ignore-rules', '--skip-git-repo-check', '-s', 'read-only', '-C', work, '-m', o.model, '--effort', o.effort,
    '--verbosity', 'medium', // the API's default; Codex's is low
    '--web-search', 'disabled', '--no-subagents', '--no-read-memories', '--output-schema', schema, ...OFF.flatMap((f) => ['--disable', f]), ...config.flatMap((c) => ['-c', c]), '-',
  ];
  const started = Date.now();
  try {
    const events = await new Promise<CodexEvent[]>((resolve, reject) => {
      const child = spawn('codex', args, { cwd: work, env: cleanEnv(), stdio: ['pipe', 'pipe', 'pipe'], signal: chat.signal });
      const seen: CodexEvent[] = [];
      let unread = '';
      let err = '';
      const timer = setTimeout(() => {
        child.kill();
        reject(new Error(`codex took longer than ${o.timeoutMs / 1000}s`));
      }, o.timeoutMs);
      child.stdout.setEncoding('utf8').on('data', (d: string) => {
        const lines = (unread + d).split('\n');
        unread = lines.pop()!;
        for (const line of lines) {
          let e: CodexEvent;
          try {
            e = JSON.parse(line);
          } catch {
            continue;
          }
          seen.push(e);
          if (e.type === 'item.started' && isLookup(e)) chat.onTool?.(e.item.tool, e.item.arguments);
        }
      });
      child.stderr.setEncoding('utf8').on('data', (d: string) => (err += d));
      child.on('error', (e) => (clearTimeout(timer), reject(e)));
      child.on('close', (code) => {
        clearTimeout(timer);
        if (seen.some((e) => /^turn\.(completed|failed)$/.test(e.type) || e.type === 'error')) resolve(seen);
        else reject(new Error(`codex exited ${code} with no result: ${err.slice(-300)}`));
      });
      child.stdin.on('error', () => {}); // it exited before reading; 'close' says why
      child.stdin.end(prompt);
    });
    return answerFromCodex(events, o.model, Date.now() - started);
  } finally {
    for (const d of [setup, work]) rmSync(d, { recursive: true, force: true });
  }
}
