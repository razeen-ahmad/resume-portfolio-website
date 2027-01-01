// Runs the eval: each case's question goes to Claude with the live MCP server, the answer goes
// through the code checks and the judge, and the run's results land in evals/results/<run>/.
//
//   npm run eval                          every case, 3 reps, on your Claude subscription
//   npm run eval -- --only rag,python --reps 1
//   npm run eval -- --backend api         bill the Anthropic API instead (needs a key or `ant auth login`)
//   npm run eval -- --null-answer         harness test: grade empty answers (every case should fail)
//   npm run eval -- --mcp-url http://localhost:8787/mcp   your local content, before deploying
//                                         (start it with `npm run preview`; subscription backend only)
//   npm run eval -- --regrade 2026-12-06T21-15 --reps 1   grade an earlier run's saved answers again with the
//                                         current cases and grader (calibration: same answers, new grader)
//   npm run eval -- --chat                ask as the site's chat: Jev's check first (with TYPESAFE_API_KEY in .env), then
//                                         its instructions, tools, model and answer format from this checkout, checked as
//                                         the chat checks it; grades `chatbot_only` too. Needs no preview running
//   npm run eval -- --chat --model gpt-6.2-sol   the same on an OpenAI model, on your ChatGPT subscription through Codex
//   npm run eval -- --chat --site http://localhost:8787   ask the site's own chat instead (its Worker, `npm run preview`):
//                                         its code end to end, on the API with the keys in .dev.vars; bills the API
//
// Options: --backend, --model, --judge-model, --effort, --reps, --only, --public-only, --concurrency, --mcp-url,
// --regrade, --chat, --site. Graded rules are each case's `judge` rules, plus its `chatbot_only` rules with --chat.
import Anthropic from '@anthropic-ai/sdk';
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { ANSWER, INCOMPLETE_REPLY, LIMITS } from '../src/lib/chat-config.ts';
import { MCP_URL } from '../src/lib/config.ts';
import { computedDates } from '../src/lib/lookups.ts';
import { skillsView } from '../src/lib/skills.ts';
import type { Content } from '../src/lib/schema.ts';
import { askWithMcp, type Answer, type AskOptions, type Effort } from './answer.ts';
import { loadCases, type EvalCase } from './cases.ts';
import { runChecks, layoutCheck } from './checks.ts';
import { askAsChat } from './as-chat.ts';
import { askSite } from './as-site.ts';
import { askWithClaudeCode, claudeCodeVersion, judgeWithClaudeCode, UsageLimitError } from './claude-code.ts';
import { codexVersion } from './codex.ts';
import { costUsd } from '../src/lib/cost.ts';
import { PROVIDERS } from '../src/lib/providers.ts';
import { checkFollowUps, followUpContext } from '../src/lib/follow-ups.ts';
import { checkTopic } from '../src/lib/gate.ts';
import { declinedReply, fixedReply } from '../src/lib/routing.ts';
import { judge, type JudgeInput, type JudgeOptions, type JudgeResult } from './judge.ts';
import { historyEntry, reviewSheet, summarize, type Row, type RunError, type RunMeta } from './report.ts';

const path = (p: string) => fileURLToPath(new URL(`../${p}`, import.meta.url));

const { values: args } = parseArgs({
  options: {
    backend: { type: 'string', default: 'subscription' },
    model: { type: 'string' },
    'judge-model': { type: 'string', default: 'claude-opus-5-5' },
    effort: { type: 'string' },
    reps: { type: 'string', default: '3' },
    only: { type: 'string' },
    'public-only': { type: 'boolean', default: false },
    concurrency: { type: 'string', default: '4' },
    'null-answer': { type: 'boolean', default: false },
    'mcp-url': { type: 'string', default: MCP_URL },
    regrade: { type: 'string' },
    chat: { type: 'boolean', default: false },
    site: { type: 'string' },
  },
});

// With --chat the answers come from the chat's setup, so its model and effort are the defaults.
const chat = args.chat;
const model = args.model ?? (chat ? ANSWER.model : 'claude-haiku-5-5');
const judgeModel = args['judge-model'];
// An OpenAI model answers on the ChatGPT subscription, as the chat only (as-chat.ts). The judge stays on Claude's.
const openai = model in PROVIDERS.openai.models;
if (openai && !chat) throw new Error('an OpenAI model needs --chat');
const byCodex = openai && !args.site && !args.regrade && !args['null-answer'];
if (args.backend !== 'subscription' && args.backend !== 'api') throw new Error('--backend is subscription or api');
const effort = (args.effort ?? (chat ? ANSWER.effort : 'medium')) as Effort;
if (chat && args.backend === 'api') throw new Error('--chat runs on the subscription only, for now; --site asks the site on the API');
// --site <url>: the answers come from that Worker's own chat (as-site.ts), on the API; the judge stays on the subscription.
if (args.site && !chat) throw new Error('--site needs --chat');
// As the chat, the tools run from this checkout (local-mcp.ts), so there is no MCP to name.
const mcpUrl = chat && !args.site ? 'this checkout' : args['mcp-url'];
const local = mcpUrl === 'this checkout' || /^https?:\/\/(localhost|127\.0\.0\.1)\b/.test(mcpUrl);
if (local && args.backend === 'api') throw new Error("--backend api connects to the MCP from Anthropic's servers, which can't reach localhost");
const reps = Number(args.reps);

const privateCases = path('.private/evals/cases.yaml');
const caseFiles = [path('evals/cases.yaml'), ...(!args['public-only'] && existsSync(privateCases) ? [privateCases] : [])];
let cases = loadCases(caseFiles, path('.private/postings'));
if (args.only) {
  const ids = args.only.split(',');
  const unknown = ids.filter((id) => !cases.some((c) => c.id === id));
  if (unknown.length) throw new Error(`unknown case ids: ${unknown.join(', ')}`);
  cases = cases.filter((c) => ids.includes(c.id));
}

// Re-grading: the earlier run's answers, by case and rep. Its answer model stands in for --model.
const saved = new Map<string, Row>();
if (args.regrade) {
  if (args['null-answer']) throw new Error('--regrade and --null-answer do not mix');
  for (const line of readFileSync(path(`evals/results/${args.regrade}/results.jsonl`), 'utf8').split('\n').filter(Boolean)) {
    const r = JSON.parse(line) as Row;
    saved.set(`${r.case}#${r.rep}`, r);
  }
}
const savedModel = [...saved.values()][0]?.model;

const contentJson = readFileSync(path('generated/content.json'), 'utf8');
// The judge's record is what the MCP serves: the content, plus what the tools compute from it (durations,
// and where each skill is used, with the note that explains an empty list).
const parsedContent = JSON.parse(contentJson) as Content;
const served = { computed_from_dates: computedDates(parsedContent, new Date()), skills_as_served: skillsView(parsedContent) };
const { resumes: _pdfOnly, ...onTheSite } = parsedContent; // the PDF versions' own wording: the MCP doesn't serve it
const record = JSON.stringify({ ...onTheSite, ...served }, null, 1);
const commit = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim();
const dirtyContent = execFileSync('git', ['status', '--porcelain', 'content'], { encoding: 'utf8' }).trim() !== '';
if (dirtyContent && !local && !args.regrade) console.warn('Warning: content/ has uncommitted changes. The live MCP may not match the record the judge sees.');

const run = new Date().toISOString().slice(0, 16).replace(':', '-') + (args['null-answer'] ? '-null' : args.regrade ? '-regrade' : '');
const meta: RunMeta = {
  run,
  date: new Date().toISOString(),
  backend: args.site ? `the site's chat at ${args.site} (API)` : args.backend,
  commit: commit + (dirtyContent ? '+dirty-content' : ''),
  contentHash: createHash('sha256').update(contentJson).digest('hex').slice(0, 12),
  model: args['null-answer'] ? 'none (null answers)' : (savedModel ?? model),
  judgeModel,
  effort,
  reps,
  mcpUrl,
  nullAnswer: args['null-answer'],
  ...(chat ? { target: 'chat' } : {}),
  ...(args.regrade ? { regradeOf: args.regrade } : {}),
  ...(args.backend === 'subscription' ? { claudeCode: claudeCodeVersion() } : {}),
  ...(byCodex ? { codex: codexVersion() } : {}),
  ...(args.site ? { site: args.site } : {}),
};
const dir = path(`evals/results/${run}`);
mkdirSync(`${dir}/traces`, { recursive: true });
// What this run is graded against, kept for comparing its answers later, once the content has changed (run-compare.ts).
writeFileSync(`${dir}/record.json`, record);

// The two ways to call Claude. Both return the same shapes, so everything after this is shared.
const api = args.backend === 'api' ? new Anthropic() : undefined;
const backend: { answer: (prompt: string, o: AskOptions) => Promise<Answer>; judge: (input: JudgeInput, o: JudgeOptions) => Promise<JudgeResult> } = api
  ? { answer: (prompt, o) => askWithMcp(api, prompt, o), judge: (input, o) => judge(api, input, o) }
  : { answer: askWithClaudeCode, judge: judgeWithClaudeCode };

const rows: Row[] = [];
const errors: RunError[] = [];
const TIMEOUT_MS = 180_000;

async function answerFor(c: EvalCase, rep: number): Promise<Answer> {
  const s = saved.get(`${c.id}#${rep}`);
  if (s) {
    const tracePath = path(`evals/results/${args.regrade}/traces/${c.id}-${rep}.json`);
    const trace = existsSync(tracePath) ? (JSON.parse(readFileSync(tracePath, 'utf8')).trace as unknown[]) : [];
    return { text: s.answer, toolCalls: s.toolCalls, model: s.model, stopReason: s.stopReason, usage: s.usage, latencyMs: s.latencyMs, costUsd: 0, trace };
  }
  if (args['null-answer']) {
    return { text: '', toolCalls: [], model: 'none', stopReason: 'end_turn', usage: { input_tokens: 0, output_tokens: 0 }, latencyMs: 0, trace: [] };
  }
  const o = { model, mcpUrl, effort, maxTokens: 16000, timeoutMs: TIMEOUT_MS };
  if (!chat) return backend.answer(c.prompt, o);
  // As the chat: same instructions and format, and the answer checked and written out by the chat's own code.
  const now = new Date();
  // The page's box holds LIMITS.questionChars and cuts a longer paste. The page says so, and its note above the
  // answer isn't in this text; the judge still grades against the whole posting, as a visitor may expect it covered.
  const asked = c.prompt.slice(0, LIMITS.questionChars);
  const cut = c.prompt.length - asked.length;
  // The site's own chat runs Jev's checks itself.
  if (args.site) {
    const a = await askSite(args.site, asked, TIMEOUT_MS);
    return { ...a, ...(cut && a.chat ? { chat: { ...a.chat, cut } } : {}) };
  }
  // Jev's check first, as on the site, so a question the site would answer with a fixed reply is graded on that reply.
  // Without a TypeSafe key it doesn't run and the question goes to Claude, as on the site when Jev fails.
  const started = Date.now();
  const gate = await checkTopic(asked, [], process.env.TYPESAFE_API_KEY);
  const gateMs = Date.now() - started;
  const kind = { kind: gate.verdict, ...(gate.scores ? { scores: gate.scores } : {}), ...(gate.error ? { error: gate.error } : {}) };
  const fixed = fixedReply(gate.verdict);
  if (fixed) {
    const none = { input_tokens: 0, output_tokens: 0 };
    return { text: fixed.text, toolCalls: [], model: 'fixed reply', stopReason: 'end_turn', usage: none, latencyMs: gateMs, costUsd: gate.costUsd, trace: [],
      chat: { layout: 'fixed', quoted: 0, dropped: 0, lead: 'none', gate: kind, ...(cut ? { cut } : {}) } };
  }
  const { answer: a, given, finished: f } = await askAsChat(parsedContent, asked, [], o, now);
  const lead = f.leadDropped ? 'dropped' : f.kind === 'answer' && f.cited.lead ? 'shown' : 'none';
  const text = f.kind === 'incomplete' ? INCOMPLETE_REPLY : f.kind === 'off_topic' ? declinedReply(gate).text : f.text;
  // Jev's check on the follow-ups, as the Worker runs it before sending: its time counts in the answer's, as there.
  const followStarted = Date.now();
  const follow = f.kind === 'answer' ? await checkFollowUps(f.cited, followUpContext([], asked), process.env.TYPESAFE_API_KEY) : undefined;
  const followMs = Date.now() - followStarted;
  const followUps = { written: given.follow_ups?.length ?? 0, shown: (follow?.cited.followUps ?? []).map((x) => x.question), ...(follow?.error ? { error: follow.error } : {}) };
  const extraUsd = gate.costUsd + (follow?.costUsd ?? 0);
  return { ...a, text, latencyMs: a.latencyMs + gateMs + followMs, ...(a.costUsd === undefined ? {} : { costUsd: a.costUsd + extraUsd }),
    chat: { layout: String(given.layout), quoted: f.quoted, dropped: f.dropped, lead, gate: kind, followUps, ...('gaps' in f ? { gaps: f.gaps } : {}), ...(cut ? { cut } : {}) } };
}

async function runOne(c: EvalCase, rep: number) {
  const rules = chat ? [...c.judge, ...c.chatbotOnly] : c.judge;
  let a: Answer;
  try {
    a = await answerFor(c, rep);
  } catch (e) {
    if (e instanceof UsageLimitError) stop(e);
    return fail({ case: c.id, rep, kind: 'answer', message: String(e) });
  }
  if (!args['null-answer'] && !args.regrade && a.chat?.layout !== 'fixed' && a.model !== model) {
    return fail({ case: c.id, rep, kind: 'served_model', message: `asked for ${model}, served by ${a.model}` });
  }
  const status: Row['status'] = a.stopReason === 'max_tokens' ? 'truncated' : a.stopReason === 'refusal' ? 'refused' : 'ok';
  const row: Row = {
    case: c.id,
    source: c.source.endsWith('.private/evals/cases.yaml') ? 'private' : 'public',
    rep,
    status,
    pass: null,
    question: c.question,
    answer: a.text,
    model: a.model,
    stopReason: a.stopReason,
    toolCalls: a.toolCalls,
    latencyMs: a.latencyMs,
    usage: a.usage,
    costUsd: a.costUsd ?? costUsd(a.model, a.usage),
    checks: [...runChecks(a.text, c, record), ...(a.chat ? [layoutCheck(a.chat.layout, c)] : [])],
    verdicts: [],
    judge: null,
    ...(a.chat ? { chat: a.chat } : {}),
  };
  if (status === 'ok') {
    try {
      const input = { record, question: c.question, answer: a.text, rules };
      const o = { model: judgeModel, effort, timeoutMs: TIMEOUT_MS };
      // Retry the grade once on the same answer, including for misquotes. A second error leaves pass null.
      const j = await backend.judge(input, o).catch((e) => {
        if (e instanceof UsageLimitError) throw e;
        console.warn(`${c.id} #${rep}: judge failed (${String(e).slice(0, 120)}), retrying`);
        return backend.judge(input, o);
      });
      if (j.model !== judgeModel) throw new Error(`judge asked for ${judgeModel}, served by ${j.model}`);
      row.verdicts = j.verdicts;
      row.judge = { model: j.model, usage: j.usage, costUsd: j.costUsd ?? costUsd(j.model, j.usage), latencyMs: j.latencyMs };
      row.pass = row.checks.every((x) => x.pass) && j.verdicts.every((v) => v.pass);
    } catch (e) {
      if (e instanceof UsageLimitError) stop(e);
      row.status = 'judge_error';
      row.judge = { error: String(e) };
    }
  }
  rows.push(row);
  appendFileSync(`${dir}/results.jsonl`, JSON.stringify(row) + '\n');
  writeFileSync(`${dir}/traces/${c.id}-${rep}.json`, JSON.stringify({ prompt: c.prompt, rules, trace: a.trace, row }, null, 1));
  console.log(`${c.id} #${rep}: ${row.status === 'ok' ? (row.pass ? 'pass' : 'FAIL') : row.status} (${(a.latencyMs / 1000).toFixed(1)}s)`);
}

let stopped = false;
function stop(e: Error) {
  if (!stopped) console.log(`\nStopping the run: ${e.message}. Nothing more will be sent.`);
  stopped = true;
}

function fail(e: RunError) {
  errors.push(e);
  appendFileSync(`${dir}/errors.jsonl`, JSON.stringify(e) + '\n');
  console.log(`${e.case} #${e.rep}: error (${e.kind}) ${e.message.slice(0, 200)}`);
}

const pairs = cases.flatMap((c) => Array.from({ length: reps }, (_, i) => ({ c, rep: i + 1 })));
// A re-grade covers only the answers the earlier run saved (a failed call left none).
const jobs = pairs.filter(({ c, rep }) => !args.regrade || saved.has(`${c.id}#${rep}`)).map(({ c, rep }) => () => runOne(c, rep));
if (args.regrade) console.log(`Re-grading ${jobs.length} saved answers from ${args.regrade}.`);
console.log(`${cases.length} cases x ${reps} reps = ${jobs.length} answers on the ${args.backend === 'api' ? 'API (billed)' : byCodex ? 'ChatGPT subscription' : 'Claude subscription'}. Answer model ${meta.model}, judge ${judgeModel}. Results: evals/results/${run}/`);
let next = 0;
await Promise.all(
  Array.from({ length: Math.min(Number(args.concurrency), jobs.length) }, async () => {
    while (next < jobs.length && !stopped) await jobs[next++]();
  }),
);

const order = (r: { case: string; rep: number }) => cases.findIndex((c) => c.id === r.case) * 1000 + r.rep;
rows.sort((a, b) => order(a) - order(b));
writeFileSync(`${dir}/report.md`, summarize(rows, errors, meta));
writeFileSync(`${dir}/review.md`, reviewSheet(rows));
// History tracks the answers over time; a re-grade measures the grader, so it stays out.
if (!args.regrade) appendFileSync(path('evals/results/history.jsonl'), JSON.stringify(historyEntry(rows, errors, meta)) + '\n');
console.log('\n' + readFileSync(`${dir}/report.md`, 'utf8').split('\n## Cases')[0]);
console.log(`Report: evals/results/${run}/report.md. Review sheet: evals/results/${run}/review.md`);
