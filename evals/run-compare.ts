// Compares two runs' saved answers side by side (compare.ts), on your Claude subscription:
//
//   npm run eval:compare -- 2026-12-11T03-20 2026-12-22T20-14            the earlier run, then the later one
//   npm run eval:compare -- <earlier> <later> --only fit-stripe --concurrency 4 --public
//
// Job postings only, unless --public: the criteria are written for a posting. Answers pair up by case and rep, so the
// run with fewer reps sets how many are compared. Writes side-by-side-<earlier>.jsonl and .md in the later run's
// folder; run again, it does only the comparisons that are missing. Nothing is asked again and no rule is graded.
import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { compareWithClaudeCode, UsageLimitError } from './claude-code.ts';
import { compareReport, type Comparison } from './compare.ts';
import type { Row } from './report.ts';

const root = fileURLToPath(new URL('..', import.meta.url));
const results = `${root}evals/results/`;
const { values: args, positionals } = parseArgs({
  allowPositionals: true,
  options: { only: { type: 'string' }, public: { type: 'boolean', default: false }, concurrency: { type: 'string', default: '4' }, 'judge-model': { type: 'string', default: 'claude-opus-5-5' } },
});
const [earlier, later] = positionals;
if (!earlier || !later || positionals.length > 2) throw new Error('give two runs: npm run eval:compare -- <earlier> <later>');
const judgeModel = args['judge-model'];

const jsonl = <T>(file: string): T[] => readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l) as T);
const answers = (run: string) => jsonl<Row>(`${results}${run}/results.jsonl`).filter((r) => r.answer && r.status !== 'truncated');

/** The record a run was answered from: saved with it since 2026-12-23; before that, the content files at its commit. */
function recordOf(run: string): string {
  const saved = `${results}${run}/record.json`;
  if (existsSync(saved)) return readFileSync(saved, 'utf8');
  const entry = jsonl<{ run: string; commit: string }>(`${results}history.jsonl`).find((e) => e.run === run);
  if (!entry) throw new Error(`no record saved for ${run}, and no line in history.jsonl to find its commit`);
  const commit = entry.commit.split('+')[0];
  if (entry.commit !== commit) console.warn(`${run} ran on uncommitted content; using the content at ${commit}, which may differ.`);
  const git = (...a: string[]) => execFileSync('git', a, { encoding: 'utf8', cwd: root });
  return git('ls-tree', '--name-only', commit, 'content/').split('\n').filter((f) => f.endsWith('.yaml')).map((f) => `# ${f}\n${git('show', `${commit}:${f}`)}`).join('\n');
}

const only = args.only?.split(',');
const before = new Map(answers(earlier).map((r) => [`${r.case}#${r.rep}`, r]));
const pairs = answers(later).filter((r) => (args.public || r.source === 'private') && (!only || only.includes(r.case))).flatMap((r) => {
  const e = before.get(`${r.case}#${r.rep}`);
  return e ? [{ e, l: r }] : [];
});
if (!pairs.length) throw new Error('the two runs share no answers to compare');

const out = `${results}${later}/side-by-side-${earlier}`;
const rows: Comparison[] = existsSync(`${out}.jsonl`) ? jsonl<Comparison>(`${out}.jsonl`) : [];
const done = new Set(rows.map((r) => `${r.case}#${r.rep}#${r.earlierFirst}`));
const [earlierRecord, laterRecord] = [recordOf(earlier), recordOf(later)];

let stopped = false;
let failed = 0;
const jobs = pairs.flatMap(({ e, l }) => [true, false].filter((f) => !done.has(`${l.case}#${l.rep}#${f}`)).map((earlierFirst) => async () => {
  const input = { earlierRecord, laterRecord, question: l.question, earlier: e.answer, later: l.answer, earlierFirst };
  const o = { model: judgeModel, effort: 'high' as const, timeoutMs: 300_000 };
  try {
    const r = await compareWithClaudeCode(input, o).catch((err) => {
      if (err instanceof UsageLimitError) throw err;
      return compareWithClaudeCode(input, o);
    });
    const row: Comparison = { case: l.case, rep: l.rep, earlierFirst, ...r };
    rows.push(row);
    appendFileSync(`${out}.jsonl`, JSON.stringify(row) + '\n');
    console.log(`${l.case} #${l.rep}: ${r.picks.overall}`);
  } catch (err) {
    if (err instanceof UsageLimitError) stopped = true;
    failed++;
    console.log(`${l.case} #${l.rep}: error ${String(err).slice(0, 200)}`);
  }
}));
console.log(`${jobs.length} comparisons on the Claude subscription (${done.size} already done), judge ${judgeModel}.`);
await Promise.all(Array.from({ length: Number(args.concurrency) }, async () => {
  for (let j; !stopped && (j = jobs.shift()); ) await j();
}));

rows.sort((a, b) => a.case.localeCompare(b.case) || a.rep - b.rep);
writeFileSync(`${out}.md`, compareReport(rows, earlier, later, judgeModel));
console.log('\n' + readFileSync(`${out}.md`, 'utf8').split("\n## Where the earlier")[0]);
if (stopped || failed) console.log(`${failed} failed${stopped ? ', and the run stopped at the usage limit' : ''}: run it again for the rest.`);
console.log(`Report: ${out.slice(root.length)}.md`);
