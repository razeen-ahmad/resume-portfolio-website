// Runs the eval on a Claude subscription instead of the API, through headless Claude Code
// (`claude -p`). Every call is a fresh session in an empty folder with none of Razeen's setup
// loaded: no CLAUDE.md, settings or memory, and no built-in tools. Answers get only the site's MCP
// server; the judge gets no tools at all.
import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { z } from 'zod';
import { ASSISTANT_SYSTEM_PROMPT, type Answer, type AskOptions, type ToolCall } from './answer.ts';
import { COMPARE_INSTRUCTIONS, CompareOutput, comparePrompt, namePicks, type Comparison, type CompareInput } from './compare.ts';
import { JUDGE_INSTRUCTIONS, JudgeOutput, judgePrompt, matchVerdicts, type JudgeInput, type JudgeOptions, type JudgeResult } from './judge.ts';
import type { OnTool } from '../src/lib/assistant.ts';
import type { Usage } from '../src/lib/cost.ts';

const SERVER = 'razeenahmad';
/** The tool Claude Code answers through when given --json-schema: the answer, not a lookup. */
export const ANSWER_TOOL = 'StructuredOutput';
// Claude Code rejects a schema that names its draft, so the $schema line is left out.
const { $schema: _draft, ...JUDGE_SCHEMA } = z.toJSONSchema(JudgeOutput);
const { $schema: _draft2, ...COMPARE_SCHEMA } = z.toJSONSchema(CompareOutput);

/** The subscription has started billing extra usage (or hit its limit). The run stops instead of spending. */
export class UsageLimitError extends Error {}

// Loose on purpose: these are Claude Code's stream-json events, and only the fields read below matter.
export type CliEvent = { type: string; subtype?: string } & Record<string, any>;

let folder: string | undefined;
const emptyFolder = () => (folder ??= mkdtempSync(join(tmpdir(), 'razeen-eval-')));

// A nested session (when run from inside Claude Code) would otherwise inherit the parent's session settings, and an
// Anthropic API key in the environment would move Claude Code from the subscription onto the API, billed.
/**
 * The Claude Code version answering, for the report: it stands between the prompt and the model, and an update changed
 * answers with nothing changed here (2026-12-21: job-fit answers made 6 lookups instead of 10, same model and prompt).
 */
export const claudeCodeVersion = (): string => {
  try {
    return execFileSync('claude', ['--version'], { encoding: 'utf8', env: cleanEnv() }).trim().split(' ')[0];
  } catch {
    return 'unknown';
  }
};

export const cleanEnv = () =>
  Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(CLAUDECODE$|CLAUDE_CODE_|CLAUDE_EFFORT$|CLAUDE_PID$|ANTHROPIC_API_KEY$)/.test(k)));

/** The tool calls in one event, each with the name the site's MCP gives it. */
export const toolUses = (e: CliEvent): { id: string; name: string; input: unknown }[] =>
  e.type !== 'assistant' || !Array.isArray(e.message?.content)
    ? []
    : e.message.content.filter((b: any) => b.type === 'tool_use').map((b: any) => ({ id: b.id, name: String(b.name).replace(`mcp__${SERVER}__`, ''), input: b.input }));

/** Tells `onTool` of each lookup in one event: the site's tools only, not the answer itself. */
export const reportLookups = (e: CliEvent, onTool: OnTool) => {
  for (const t of toolUses(e)) if (t.name !== ANSWER_TOOL) onTool(t.name, t.input);
};

// `onEvent` sees each event as Claude Code prints it, for what has to be shown before the session ends. `signal` ends
// the session early: Claude Code is stopped and the promise rejects.
function runClaude(
  args: string[],
  stdin: string,
  timeoutMs: number,
  env: Record<string, string> = {},
  onEvent?: (e: CliEvent) => void,
  signal?: AbortSignal,
): Promise<CliEvent[]> {
  const base = ['-p', '--no-session-persistence', '--setting-sources', '', '--strict-mcp-config', '--tools', '', '--output-format', 'stream-json', '--verbose'];
  return new Promise((resolve, reject) => {
    const child = spawn('claude', [...base, ...args], { cwd: emptyFolder(), env: { ...cleanEnv(), ...env }, stdio: ['pipe', 'pipe', 'pipe'], signal });
    let out = '';
    let unread = '';
    let err = '';
    // As text, decoded across chunks: a character whose bytes arrive in two chunks would otherwise become two
    // replacement characters, and a quote holding it (an accent, a dash, curly quotes) would fail the word-for-word check.
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error(`claude -p took longer than ${timeoutMs / 1000}s`));
    }, timeoutMs);
    child.stdout.on('data', (d) => {
      out += d;
      if (!onEvent) return;
      const lines = (unread + d).split('\n');
      unread = lines.pop()!;
      for (const line of lines) {
        let e: CliEvent;
        try {
          e = JSON.parse(line);
        } catch {
          continue;
        }
        onEvent(e);
      }
    });
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      const events = out.split('\n').flatMap((line) => {
        try {
          return [JSON.parse(line) as CliEvent];
        } catch {
          return [];
        }
      });
      try {
        checkUsage(events);
        if (!events.some((e) => e.type === 'result')) throw new Error(`claude -p exited ${code} with no result: ${err.slice(0, 300)}`);
        resolve(events);
      } catch (e) {
        reject(e);
      }
    });
    child.stdin.end(stdin);
  });
}

export function checkUsage(events: CliEvent[]) {
  for (const e of events.filter((e) => e.type === 'rate_limit_event')) {
    const info = e.rate_limit_info ?? {};
    if (info.isUsingOverage) throw new UsageLimitError('the subscription is now billing extra usage');
    if (info.status && info.status !== 'allowed' && info.status !== 'allowed_warning') throw new UsageLimitError(`subscription limit: ${info.status}`);
  }
}

function result(events: CliEvent[]): CliEvent {
  const r = events.findLast((e) => e.type === 'result')!;
  if (r.is_error || r.subtype !== 'success') throw new Error(`claude -p failed: ${r.subtype} ${r.api_error_status ?? ''} ${String(r.result ?? '').slice(0, 200)}`);
  return r;
}

function usageOf(r: CliEvent, model: string): Usage {
  const u = r.modelUsage?.[model];
  if (!u) throw new Error(`no usage for ${model}; models used: ${Object.keys(r.modelUsage ?? {}).join(', ')}`);
  return { input_tokens: u.inputTokens, output_tokens: u.outputTokens, cache_creation_input_tokens: u.cacheCreationInputTokens, cache_read_input_tokens: u.cacheReadInputTokens };
}

/** Builds an Answer from one session's events. Pure, so it is unit-tested on recorded events. */
export function answerFromEvents(events: CliEvent[], model: string): Answer {
  const init = events.find((e) => e.type === 'system' && e.subtype === 'init');
  const status = init?.mcp_servers?.find((s: { name: string }) => s.name === SERVER)?.status;
  if (status !== 'connected') throw new Error(`MCP server ${SERVER} was ${status ?? 'missing'}`);
  const blocks = (role: string) => events.filter((e) => e.type === role).flatMap((e) => (Array.isArray(e.message?.content) ? e.message.content : []));
  const failed = new Map<string, boolean>(blocks('user').filter((b) => b.type === 'tool_result').map((b) => [b.tool_use_id, Boolean(b.is_error)]));
  // Claude Code sends each block of a model turn as its own event, all carrying the turn's message id: a round is one turn.
  const turns: unknown[] = [];
  const toolCalls: ToolCall[] = events
    .filter((e) => e.type === 'assistant')
    .flatMap((e, i) => {
      const turn = e.message?.id ?? `event ${i}`;
      if (!turns.includes(turn)) turns.push(turn);
      return toolUses(e).map((t) => ({ name: t.name, input: t.input, isError: failed.get(t.id) ?? null, round: turns.indexOf(turn) }));
    });
  const r = result(events);
  return {
    text: String(r.result ?? '').trim(),
    toolCalls,
    model: init?.model ?? 'unknown',
    stopReason: r.stop_reason ?? null,
    usage: usageOf(r, model),
    latencyMs: r.duration_ms,
    costUsd: r.total_cost_usd,
    trace: events.filter((e) => e.type === 'assistant' || e.type === 'user' || e.type === 'result'),
    ...(r.structured_output !== undefined ? { structured: r.structured_output } : {}),
  };
}

/**
 * `chat` swaps the plain assistant for the site's chat: its instructions, its answer format as the JSON schema, and
 * its cap on what one call writes, thinking included. The tools still come over MCP, so they are the same tools
 * with the same descriptions and output.
 */
export async function askWithClaudeCode(
  prompt: string,
  o: AskOptions,
  chat?: { system: string; schema: object; maxTokens: number; onTool?: OnTool; signal?: AbortSignal },
): Promise<Answer> {
  const mcp = JSON.stringify({ mcpServers: { [SERVER]: { type: 'http', url: o.mcpUrl } } });
  const events = await runClaude(
    [
      '--model', o.model, '--effort', o.effort, '--mcp-config', mcp, '--allowedTools', `mcp__${SERVER}`,
      '--system-prompt', chat?.system ?? ASSISTANT_SYSTEM_PROMPT,
      ...(chat ? ['--json-schema', JSON.stringify(chat.schema)] : []),
    ],
    prompt,
    o.timeoutMs,
    chat ? { CLAUDE_CODE_MAX_OUTPUT_TOKENS: String(chat.maxTokens) } : {},
    chat?.onTool ? (e) => reportLookups(e, chat.onTool!) : undefined,
    chat?.signal,
  );
  return answerFromEvents(events, o.model);
}

export async function judgeWithClaudeCode(input: JudgeInput, o: JudgeOptions): Promise<JudgeResult> {
  const events = await runClaude(
    ['--model', o.model, '--effort', o.effort, '--system-prompt', JUDGE_INSTRUCTIONS, '--json-schema', JSON.stringify(JUDGE_SCHEMA)],
    judgePrompt(input),
    o.timeoutMs,
  );
  const r = result(events);
  const parsed = JudgeOutput.parse(r.structured_output);
  const init = events.find((e) => e.type === 'system' && e.subtype === 'init');
  return { verdicts: matchVerdicts(input, parsed.verdicts), model: init?.model ?? 'unknown', usage: usageOf(r, o.model), latencyMs: r.duration_ms, costUsd: r.total_cost_usd };
}

/** One side-by-side comparison (compare.ts). */
export async function compareWithClaudeCode(input: CompareInput, o: JudgeOptions): Promise<Pick<Comparison, 'picks' | 'reasoning'>> {
  const events = await runClaude(
    ['--model', o.model, '--effort', o.effort, '--system-prompt', COMPARE_INSTRUCTIONS, '--json-schema', JSON.stringify(COMPARE_SCHEMA)],
    comparePrompt(input),
    o.timeoutMs,
  );
  const init = events.find((e) => e.type === 'system' && e.subtype === 'init');
  if (init?.model !== o.model) throw new Error(`asked for ${o.model}, served by ${init?.model ?? 'unknown'}`);
  const parsed = CompareOutput.parse(result(events).structured_output);
  return { picks: namePicks(parsed, input.earlierFirst), reasoning: parsed.reasoning };
}

/** One call that returns data in the given shape, with no tools: the résumé download's match, on the subscription. */
export async function structuredWithClaudeCode(system: string, prompt: string, schema: object, o: JudgeOptions): Promise<{ data: unknown; usage: Usage; latencyMs: number }> {
  const events = await runClaude(['--model', o.model, '--effort', o.effort, '--system-prompt', system, '--json-schema', JSON.stringify(schema)], prompt, o.timeoutMs);
  const r = result(events);
  if (r.structured_output === undefined) throw new Error('no structured answer');
  return { data: r.structured_output, usage: usageOf(r, o.model), latencyMs: r.duration_ms };
}
