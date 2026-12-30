// Turns graded rows into the run report, the review sheet Razeen labels, and one line of history.
import { ANSWER_TOOL } from './claude-code.ts';
import type { CheckResult } from './checks.ts';
import type { ChatDetails, ToolCall } from './answer.ts';
import type { RuleVerdict } from './judge.ts';
import type { Gaps } from '../src/lib/cited-answer.ts';
import type { Usage } from '../src/lib/cost.ts';
import { ANSWER, LIMITS } from '../src/lib/chat-config.ts';

export interface Row {
  case: string;
  source: string;
  rep: number;
  /** ok: graded. truncated: hit max_tokens. refused: the model declined. judge_error: the judge failed, so the answer is ungraded. */
  status: 'ok' | 'truncated' | 'refused' | 'judge_error';
  /** Null unless status is ok. */
  pass: boolean | null;
  question: string;
  answer: string;
  model: string;
  stopReason: string | null;
  toolCalls: ToolCall[];
  latencyMs: number;
  usage: Usage;
  costUsd: number | null;
  checks: CheckResult[];
  verdicts: RuleVerdict[];
  judge: { model: string; usage: Usage; costUsd: number | null; latencyMs: number } | { error: string } | null;
  /** With --chat: the answer's layout, quotes, lead and kind of message (evals/answer.ts). */
  chat?: ChatDetails;
}

export interface RunError {
  case: string;
  rep: number;
  kind: 'answer' | 'served_model';
  message: string;
}

export interface RunMeta {
  run: string;
  date: string;
  backend: string;
  commit: string;
  contentHash: string;
  model: string;
  judgeModel: string;
  effort: string;
  reps: number;
  mcpUrl: string;
  nullAnswer: boolean;
  /** Set when this run re-graded the saved answers of an earlier run instead of asking again. */
  regradeOf?: string;
  /** 'chat': answers came from the chat's instructions and format, and chatbot_only rules were graded. */
  target?: string;
  /** The Claude Code version, on the subscription. */
  claudeCode?: string;
  /** The Codex version that answered, for an OpenAI model on the ChatGPT subscription. */
  codex?: string;
  /** Set when the answers came from the site's own chat at this URL (as-site.ts), on the API. */
  site?: string;
}

/** 95% Wilson interval for k passes out of n. */
export function wilson(k: number, n: number): [number, number] {
  if (n === 0) return [0, 1];
  const z = 1.96;
  const p = k / n;
  const mid = (p + (z * z) / (2 * n)) / (1 + (z * z) / n);
  const half = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / (1 + (z * z) / n);
  return [Math.max(0, mid - half), Math.min(1, mid + half)];
}

const pct = (x: number) => `${Math.round(x * 100)}%`;
const usd = (x: number) => `$${x.toFixed(x < 1 ? 3 : 2)}`;
const percentile = (xs: number[], q: number) => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(q * s.length))];
};
const sum = (xs: (number | null)[]) => xs.reduce<number>((a, b) => a + (b ?? 0), 0);
/**
 * Whether the live chat would have cut this answer short: more tool rounds, or more tools in one round, than it
 * allows. The subscription backend doesn't apply those limits, so the eval counts them instead.
 */
export function overChatLimits(calls: ToolCall[]): boolean {
  const perRound = new Map<number, number>();
  for (const t of calls) if (t.name !== ANSWER_TOOL && t.round !== undefined) perRound.set(t.round, (perRound.get(t.round) ?? 0) + 1);
  return perRound.size > ANSWER.maxToolRounds || [...perRound.values()].some((n) => n > ANSWER.maxToolsPerRound);
}

/** How often each value appears, most first: "fit 21, answer 6". */
const tally = (xs: (string | undefined)[]) => {
  const n = new Map<string, number>();
  for (const x of xs) if (x !== undefined) n.set(x, (n.get(x) ?? 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1]).map(([x, k]) => `${x} ${k}`).join(', ') || 'none';
};
const judgeCost = (r: Row) => (r.judge && 'costUsd' in r.judge ? r.judge.costUsd : 0);

interface RuleStat {
  rule: string;
  kind: string;
  cases: Set<string>;
  pass: number;
  total: number;
}

/** Pass counts for every rule, code checks and judge rules alike, over graded rows. */
export function ruleStats(rows: Row[]): RuleStat[] {
  const stats = new Map<string, RuleStat>();
  const add = (rule: string, kind: string, c: string, pass: boolean) => {
    const s = stats.get(`${kind}:${rule}`) ?? { rule, kind, cases: new Set<string>(), pass: 0, total: 0 };
    s.cases.add(c);
    s.total++;
    if (pass) s.pass++;
    stats.set(`${kind}:${rule}`, s);
  };
  for (const r of rows.filter((r) => r.status === 'ok')) {
    for (const c of r.checks) add(c.rule, c.kind, r.case, c.pass);
    for (const v of r.verdicts) add(v.rule, 'judge', r.case, v.pass);
  }
  return [...stats.values()].sort((a, b) => a.pass / a.total - b.pass / b.total);
}

/**
 * What answers called missing from the site, for finding gaps in the list of equivalent terms: a term said to be absent
 * that is on record under another name needs an entry in same-terms.ts.
 */
function gapLines(rows: Row[]): string[] {
  const count = (pick: (g: Gaps) => string[]) => {
    const n = new Map<string, number>();
    for (const r of rows) for (const t of r.chat?.gaps ? pick(r.chat.gaps) : []) n.set(t.toLowerCase(), (n.get(t.toLowerCase()) ?? 0) + 1);
    return [...n].sort((a, b) => b[1] - a[1]).map(([t, k]) => (k > 1 ? `${t} (${k})` : t)).join(', ') || 'none';
  };
  if (!rows.some((r) => r.chat?.gaps)) return [];
  return [
    '## Said to be missing',
    '',
    `Not found on the site, so the answer says so (one that is there under another name belongs in src/lib/same-terms.ts): ${count((g) => g.absent)}.`,
    '',
    `Only on the skills list: ${count((g) => g.listed)}.`,
    '',
    `Found on the site, so left out of the answer: ${count((g) => g.onRecord)}.`,
    '',
  ];
}

export function summarize(rows: Row[], errors: RunError[], meta: RunMeta): string {
  const graded = rows.filter((r) => r.status === 'ok');
  const passed = graded.filter((r) => r.pass).length;
  const site = Boolean(meta.site);
  const [lo, hi] = wilson(passed, graded.length);
  const count = (s: Row['status']) => rows.filter((r) => r.status === s).length;
  const latencies = rows.map((r) => r.latencyMs);
  const unverified = rows.flatMap((r) => r.verdicts).filter((v) => v.judgePass && !v.quotesFound).length;
  const caseIds = [...new Set(rows.map((r) => r.case).concat(errors.map((e) => e.case)))];
  const tools = new Map<string, number>();
  for (const r of rows) for (const t of r.toolCalls) tools.set(t.name, (tools.get(t.name) ?? 0) + 1);

  const lines = [
    `# Eval run ${meta.run}`,
    '',
    `Answer model ${meta.model} (effort ${meta.effort}), judge ${meta.judgeModel}, via ${meta.backend}${meta.claudeCode ? ` (Claude Code ${meta.claudeCode}${meta.codex ? `, answers by Codex ${meta.codex}` : ''})` : ''}, ${meta.reps} reps, commit ${meta.commit}, content ${meta.contentHash}, MCP ${meta.mcpUrl}${meta.nullAnswer ? ', **null answers (harness test)**' : ''}.`,
    ...(meta.target === 'chat'
      ? ['', `**Asked as the site's chat**: its instructions and answer format, checked by its own code; \`chatbot_only\` rules graded too. Quotes dropped by the checks: ${sum(rows.map((r) => r.chat?.dropped ?? 0))} of ${sum(rows.map((r) => r.chat?.quoted ?? 0))}. Layouts: ${tally(rows.map((r) => r.chat?.layout))}. Leads: ${tally(rows.map((r) => r.chat?.lead))}. Follow-ups: ${sum(rows.map((r) => r.chat?.followUps?.written ?? 0))} written, ${sum(rows.map((r) => r.chat?.followUps?.shown.length ?? 0))} shown after code's and Jev's checks.`,
        site
          ? "Jev's checks ran in the site's own chat, which doesn't say which kind it found."
          : `Kinds of message from Jev's check ("fixed" layouts got the site's fixed reply): ${tally(rows.map((r) => r.chat?.gate.kind))}.${rows.some((r) => r.chat?.gate.error === 'no TypeSafe key') ? ' No TypeSafe key in .env, so the check didn\'t run and every question went to Claude, as on the site when Jev fails.' : ''}`,
        `Questions cut at the chat's ${LIMITS.questionChars.toLocaleString('en-US')}-character limit, as the page cuts a paste (graded against the whole posting): ${rows.filter((r) => r.chat?.cut).length} answers.`,
        `Over the live chat's limits (${ANSWER.maxToolRounds} tool rounds, ${ANSWER.maxToolsPerRound} tools a round), which ${site ? 'the site applied' : "this run doesn't apply"}: ${rows.filter((r) => overChatLimits(r.toolCalls)).length} answers. Latency p50 by layout: ${[...new Set(rows.map((r) => r.chat?.layout ?? 'none'))].map((l) => `${l} ${(percentile(rows.filter((r) => (r.chat?.layout ?? 'none') === l).map((r) => r.latencyMs), 0.5) / 1000).toFixed(1)}s`).join(', ')}.`]
      : []),
    ...(meta.regradeOf ? ['', `**Re-grade of run ${meta.regradeOf}'s saved answers** with the current cases and grader. Answer cost and latency are from that run; the answers cost nothing here.`] : []),
    '',
    `**Pass rate: ${passed}/${graded.length} answers (${graded.length ? pct(passed / graded.length) : 'n/a'}, 95% interval ${pct(lo)} to ${pct(hi)}).**`,
    `Not graded: ${count('truncated')} truncated, ${count('refused')} refused, ${count('judge_error')} judge errors, ${errors.length} failed calls (errors.jsonl).`,
    `Judge said yes but its quote wasn't in the answer: ${unverified} times (counted as fails; worth a look).`,
    '',
    `Cost${meta.backend === 'subscription' && !site ? ' at API prices (charged to the subscription, not billed)' : ''}: ${site
      ? `answers billed to the API, each one's cost in the preview's log (the reply doesn't say); judge ${usd(sum(rows.map(judgeCost)))} at API prices, charged to the subscription`
      : `answers ${usd(sum(rows.map((r) => r.costUsd)))}, judge ${usd(sum(rows.map(judgeCost)))}`}. Latency per answer: p50 ${(percentile(latencies, 0.5) / 1000).toFixed(1)}s, p95 ${(percentile(latencies, 0.95) / 1000).toFixed(1)}s.`,
    `Tool calls: ${[...tools].map(([n, k]) => `${n} ${k}`).join(', ') || 'none'} (${(sum([...tools.values()]) / Math.max(1, rows.length)).toFixed(1)} per answer).`,
    '',
    ...gapLines(rows),
    '## Cases',
    '',
    '| case | passed | failing rules |',
    '|---|---|---|',
    ...caseIds.map((id) => {
      const rs = rows.filter((r) => r.case === id);
      const ok = rs.filter((r) => r.status === 'ok');
      const failing = new Set(ok.flatMap((r) => [...r.checks.filter((c) => !c.pass).map((c) => c.rule), ...r.verdicts.filter((v) => !v.pass).map((v) => v.rule)]));
      const other = rs.length - ok.length + errors.filter((e) => e.case === id).length;
      return `| ${id} | ${ok.filter((r) => r.pass).length}/${ok.length}${other ? ` (+${other} ungraded)` : ''} | ${[...failing].map(short).join('; ')} |`;
    }),
    '',
    '## Rules, worst first',
    '',
    '| rule | kind | passed | cases |',
    '|---|---|---|---|',
    ...ruleStats(rows).map((s) => `| ${short(s.rule)} | ${s.kind} | ${s.pass}/${s.total} | ${s.cases.size > 3 ? `${s.cases.size} cases` : [...s.cases].join(', ')} |`),
  ];
  return lines.join('\n') + '\n';
}

const short = (s: string) => (s.length > 90 ? `${s.slice(0, 87)}...` : s).replace(/\|/g, '\\|');

const fence = (text: string) => {
  const longest = Math.max(2, ...[...text.matchAll(/`+/g)].map((m) => m[0].length));
  const f = '`'.repeat(longest + 1);
  return `${f}\n${text}\n${f}`;
};

/** The first rep of each case, laid out for Razeen to label pass or fail before reading the verdicts. */
export function reviewSheet(rows: Row[]): string {
  const out = ['# Review sheet', '', 'For each answer: write your own label (pass or fail, and why) before reading the grader below it.', ''];
  for (const r of rows.filter((r) => r.rep === 1)) {
    const question = r.question.replace(/<posting>[\s\S]*<\/posting>/, '<posting>(see .private/postings)</posting>');
    out.push(
      `## ${r.case}`,
      '',
      fence(question),
      '',
      `Tools: ${r.toolCalls.map((t) => t.name).join(', ') || 'none'}`,
      ...(r.chat ? ['', `Layout: ${r.chat.layout}, lead ${r.chat.lead}, kind ${r.chat.gate.kind}`] : []),
      ...(r.chat?.followUps ? ['', `Follow-ups shown: ${r.chat.followUps.shown.map((q) => `"${q}"`).join(' / ') || 'none'} (${r.chat.followUps.written} written${r.chat.followUps.error ? `; Jev: ${r.chat.followUps.error}` : ''})`] : []),
      '',
      fence(r.answer || '(empty)'),
      '',
      '**Your label:** ',
      '',
      '<details><summary>Grader</summary>',
      '',
      `Status ${r.status}, overall ${r.pass === null ? 'ungraded' : r.pass ? 'PASS' : 'FAIL'}.`,
      '',
      ...r.checks.map((c) => `- ${c.pass ? 'pass' : 'FAIL'} (${c.kind}) ${c.rule}${c.detail ? `: ${c.detail}` : ''}`),
      ...r.verdicts.map((v) => `- ${v.pass ? 'pass' : 'FAIL'} (judge) ${v.rule}\n  - ${v.reasoning}${v.quotes.length ? `\n  - quotes: ${v.quotes.map((q) => `"${q}"`).join(' / ')}${v.quotesFound ? '' : ' **(not found in the answer)**'}` : ''}`),
      ...(r.judge && 'error' in r.judge ? [`- judge error: ${r.judge.error}`] : []),
      '',
      '</details>',
      '',
    );
  }
  return out.join('\n');
}

/** One line for history.jsonl, so runs can be compared over time. */
export function historyEntry(rows: Row[], errors: RunError[], meta: RunMeta) {
  const graded = rows.filter((r) => r.status === 'ok');
  const perCase: Record<string, string> = {};
  for (const id of new Set(rows.map((r) => r.case))) {
    const ok = graded.filter((r) => r.case === id);
    perCase[id] = `${ok.filter((r) => r.pass).length}/${ok.length}`;
  }
  return {
    ...meta,
    graded: graded.length,
    passed: graded.filter((r) => r.pass).length,
    truncated: rows.filter((r) => r.status === 'truncated').length,
    refused: rows.filter((r) => r.status === 'refused').length,
    judgeErrors: rows.filter((r) => r.status === 'judge_error').length,
    failedCalls: errors.length,
    answerCostUsd: sum(rows.map((r) => r.costUsd)),
    judgeCostUsd: sum(rows.map(judgeCost)),
    p50LatencyMs: percentile(rows.map((r) => r.latencyMs), 0.5),
    perCase,
    perRule: Object.fromEntries(ruleStats(rows).map((s) => [`${s.kind}: ${s.rule}`, `${s.pass}/${s.total}`])),
  };
}
