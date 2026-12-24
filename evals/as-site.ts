// Asks the site's own chat, POST /api/chat on the local Worker (`npm run preview`), for --site: the site's code end to
// end, on the API with the keys in .dev.vars, with its lookup limits, its cap on tool output, Jev's checks and its
// spending cap. The subscription eval asks through Claude Code, which stands between the prompt and the model and can
// change with an update (2026-12-21: job-fit answers made 6 lookups instead of 10, same model and prompt); this is the
// check that it still tells the truth about the site. It bills the API. The reply holds no cost or token counts: the
// Worker logs those, one line per question, in the preview's output.
import { ANSWER, STEPS } from '../src/lib/chat-config.ts';
import { readEvents, STREAM_TYPE } from '../src/lib/chat-stream.ts';
import type { CitedAnswer } from '../src/lib/cited-answer.ts';
import type { Answer } from './answer.ts';

/** Turnstile's test token: the preview swaps in the always-pass test keys, which accept any token. */
const TEST_TOKEN = 'XXXX.DUMMY.TOKEN.XXXX';

/** The tool a lookup's phrase stands for: each phrase is fixed text, or fixed text around a project name or query. */
export function toolOfStep(step: string): string | undefined {
  const mark = '\u0000';
  for (const [name, phrase] of Object.entries(STEPS)) {
    const [before, after = ''] = (typeof phrase === 'string' ? phrase : phrase(mark)).split(mark);
    if (step === before || (typeof phrase !== 'string' && step.startsWith(before) && step.endsWith(after))) return name;
  }
  return undefined;
}

/** One question to the Worker's chat at `siteUrl`, as the page sends it with no history. Throws on an error or a pause. */
export async function askSite(siteUrl: string, question: string, timeoutMs: number): Promise<Answer> {
  const started = Date.now();
  const res = await fetch(new URL('/api/chat', siteUrl), {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ question, history: [], turnstileToken: TEST_TOKEN }),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const events: unknown[] = [];
  if (res.headers.get('content-type')?.startsWith(STREAM_TYPE) && res.body) await readEvents(res.body, (e) => events.push(e));
  else events.push(await res.json());
  const final = events.at(-1) as { kind?: string; answer?: string; cited?: CitedAnswer } | undefined;
  if (!final?.kind || typeof final.answer !== 'string') throw new Error(`site sent no answer (HTTP ${res.status})`);
  if (final.kind === 'error' || final.kind === 'paused') throw new Error(`site replied ${final.kind}: ${final.answer}`);
  const steps = events.flatMap((e) => (typeof (e as { step?: unknown }).step === 'string' ? [(e as { step: string }).step] : []));
  const cited = final.cited;
  const quoted = cited ? [...cited.direct, ...cited.closest].reduce((n, i) => n + i.quotes.length, 0) : 0;
  return {
    text: final.answer,
    toolCalls: steps.map((s) => ({ name: toolOfStep(s) ?? 'unknown', input: {}, isError: null })),
    model: ANSWER.model,
    stopReason: 'end_turn',
    usage: { input_tokens: 0, output_tokens: 0 },
    latencyMs: Date.now() - started,
    costUsd: 0,
    trace: events,
    chat: {
      layout: cited?.layout ?? (final.kind === 'answer' ? 'answer' : 'fixed'),
      quoted,
      dropped: 0,
      lead: cited?.lead ? 'shown' : 'none',
      gate: { kind: 'unknown' },
      followUps: { written: 0, shown: (cited?.followUps ?? []).map((f) => f.question) },
    },
  };
}
