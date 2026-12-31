// The chat's progress bar while an answer is written. The chat sends each lookup as it's made but can't say how far
// along an answer is, so the bar is paced from the eval's answer times. Razeen's rules (2026-12-10, after watching five versions; test/progress.test.ts
// checks them):
// - Slow at first, then faster, on one smooth curve: no corner, no sudden speed-up or stop.
// - No sudden finish: the bar is paced to the typical answer, which arrives with it at 80%, and the page then glides
//   it to full while the answer appears.
// - A slower answer may crawl toward the 90% ceiling; past the time 9 in 10 answers take, the page says so.

import type { ModelName } from './providers.ts';

/**
 * How long each model's answers take in the eval. Sonnet: 2026-12-10, 63 questions and 21 postings. GPT: 2026-12-30,
 * 13 postings on the API; its questions, 25 through Codex, not yet timed on the API. `typical`: half were done by then; the bar is paced to it. `slow`: 9 in 10 were done by then; past it, the
 * page says this one is taking longer than most.
 */
export interface AnswerTimes {
  question: { typical: number; slow: number };
  posting: { typical: number; slow: number };
}
export const ANSWER_MS = {
  'claude-sonnet-5-5': { question: { typical: 8_000, slow: 11_000 }, posting: { typical: 26_000, slow: 38_000 } },
  'gpt-6.2-sol': { question: { typical: 23_000, slow: 40_000 }, posting: { typical: 79_000, slow: 87_000 } },
} as const satisfies Partial<Record<ModelName, AnswerTimes>>;

/** A model not timed yet gets the slowest one's times: a bar that finishes early looks better than one that stalls. */
export const answerTimes = (model: ModelName): AnswerTimes => (ANSWER_MS as Partial<Record<ModelName, AnswerTimes>>)[model] ?? ANSWER_MS['gpt-6.2-sol'];

const START = 0.05; // enough to show it has begun
const AT_TYPICAL = 0.8; // where the bar is when a typical answer arrives: most of the way, so the finish is short
// Never full before the answer arrives, and kept well short of full, so a slow answer never sits at 99% looking stuck
// (Razeen, 2026-12-10; it was 97%). The bar still has 10 points to cover after the expected time.
const CEILING = 0.9;
// How fast the bar eases toward the ceiling: set so it is at AT_TYPICAL at the typical time.
const RATE = -Math.log(1 - (AT_TYPICAL - START) / (CEILING - START));
// How slow the start is: 1 would be fast at first, higher is slower. 1.5, the demo's A: Razeen's pick, 2026-12-10.
const SHAPE = 1.5;

/** A question this long is taken for a pasted job posting: the eval's postings are 2,000+ characters, its questions under 100. */
export const POSTING_CHARS = 1_000;

export const answerMs = (question: string, times: AnswerTimes) => (question.length >= POSTING_CHARS ? times.posting : times.question);

/**
 * The bar as text: `cells` blocks, the leading one filled in eighths, so a slow answer's crawl toward the ceiling
 * still shows (Razeen, 2026-12-12). Empty cells are shaded, so the bar keeps its length.
 */
export function blockBar(fraction: number, cells = 10): string {
  const eighths = Math.round(Math.min(1, Math.max(0, fraction)) * cells * 8);
  const full = Math.floor(eighths / 8);
  const part = eighths % 8;
  return '█'.repeat(full) + (part ? PARTS[part] : '') + '░'.repeat(cells - full - (part ? 1 : 0));
}
const PARTS = ['', '▏', '▎', '▍', '▌', '▋', '▊', '▉'];

/**
 * The faint lines where the answer will go, drawn in the bar's light shade, with a darker band stepping across them
 * (Razeen, 2026-12-12): `step` cells every `stepMs`, from just before the lines to just past the longest, then again.
 * `cells` is each line's length; the band crosses them all at once.
 */
export const BAND = { cells: 6, step: 4, stepMs: 100 } as const;
export function shadeLines(cells: readonly number[], ms: number): string[] {
  const steps = Math.ceil((Math.max(0, ...cells) + BAND.cells) / BAND.step);
  const from = (Math.floor(ms / BAND.stepMs) % steps) * BAND.step - BAND.cells;
  return cells.map((n) => Array.from({ length: n }, (_, i) => (i >= from && i < from + BAND.cells ? '▒' : '░')).join(''));
}

/** How full the bar is `ms` into a wait whose typical length is `typicalMs`, from 0 to 1. */
export function progressAt(ms: number, typicalMs: number): number {
  const t = Math.max(0, ms) / typicalMs; // 1 at the typical time
  return START + (CEILING - START) * (1 - Math.exp(-RATE * t ** SHAPE));
}
