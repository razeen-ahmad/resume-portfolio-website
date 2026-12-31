// The chat's progress bar: paced from the eval's answer times, slow then fast, smooth, never full before the answer.
import { describe, it, expect } from 'vitest';
import { MODEL } from '../src/lib/chat-config.ts';
import { ANSWER_MS, answerMs, answerTimes, BAND, blockBar, POSTING_CHARS, progressAt, shadeLines } from '../src/lib/progress.ts';

describe('the progress bar', () => {
  const T = 10_000;
  const at = (fraction: number) => progressAt(fraction * T, T);

  it('shows it has begun, without claiming much', () => {
    expect(at(0)).toBeGreaterThan(0.02);
    expect(at(0)).toBeLessThan(0.1);
  });

  it('moves slowly at first, then faster (Razeen, 2026-12-10)', () => {
    expect(at(0.1) - at(0)).toBeLessThan(at(0.5) - at(0.4));
  });

  it('changes pace smoothly: no sudden speed-up or stop (the first draft changed by 0.048 at its corner)', () => {
    const step = (f: number) => at(f + 0.05) - at(f);
    for (let f = 0; f < 5; f += 0.05) expect(Math.abs(step(f + 0.05) - step(f))).toBeLessThan(0.03);
  });

  it('is at 80% when a typical answer arrives, so the finish is short', () => {
    expect(at(1)).toBeCloseTo(0.8, 6);
  });

  it('stays below 90%, never near full, however long the answer takes', () => {
    expect(at(100)).toBeLessThanOrEqual(0.9);
  });

  it('keeps moving past the expected time, and never fills before the answer', () => {
    expect(at(1.5)).toBeGreaterThan(at(1));
    expect(at(3)).toBeGreaterThan(at(1.5));
    expect(at(100)).toBeLessThan(1);
  });

  it('never goes backwards', () => {
    for (let f = 0; f < 5; f += 0.05) expect(at(f + 0.05)).toBeGreaterThanOrEqual(at(f));
  });

  it('expects longer for a pasted posting than for a question, and calls an answer slow only after the typical time', () => {
    const times = answerTimes(MODEL);
    expect(answerMs('Has he used Kafka?', times)).toBe(times.question);
    expect(answerMs('x'.repeat(POSTING_CHARS), times)).toBe(times.posting);
    for (const m of Object.values(ANSWER_MS)) for (const t of Object.values(m)) expect(t.slow).toBeGreaterThan(t.typical);
  });

  it('gives a model not timed yet times to go by', () => {
    expect(answerTimes('claude-opus-5-5').posting.typical).toBeGreaterThan(0);
  });
});

describe('the bar as blocks (Razeen, 2026-12-12)', () => {
  it('keeps its length, with whole blocks, then the leading one in eighths, then shade', () => {
    expect(blockBar(0)).toBe('░░░░░░░░░░');
    expect(blockBar(0.05)).toBe('▌░░░░░░░░░');
    expect(blockBar(0.8)).toBe('████████░░');
    expect(blockBar(0.8 + 1 / 80)).toBe('████████▏░');
    expect(blockBar(1)).toBe('██████████');
    expect(blockBar(2)).toBe('██████████');
    for (let f = 0; f <= 1; f += 0.01) expect([...blockBar(f)]).toHaveLength(10);
  });

  it("shows a slow answer's crawl toward the ceiling, step by step", () => {
    const T = 10_000;
    const seen = new Set<string>();
    for (let ms = T; ms <= 4 * T; ms += 250) seen.add(blockBar(progressAt(ms, T)));
    expect(seen.size).toBeGreaterThanOrEqual(5);
  });
});

describe('the faint lines (Razeen, 2026-12-12)', () => {
  const cells = [40, 34, 26];
  const band = (line: string) => [...line].flatMap((c, i) => (c === '▒' ? [i] : []));

  it('starts as plain light shade, each line its own length', () => {
    expect(shadeLines(cells, 0)).toEqual(cells.map((n) => '░'.repeat(n)));
  });

  it('steps a band of darker shade across every line at once, never changing a line’s length', () => {
    const lines = shadeLines(cells, 3 * BAND.stepMs);
    expect(lines.map((l) => [...l].length)).toEqual(cells);
    const at = band(lines[0]);
    expect(at).toHaveLength(BAND.cells);
    for (const l of lines) expect(band(l)).toEqual(at);
    expect(band(shadeLines(cells, 4 * BAND.stepMs)[0])[0]).toBe(at[0] + BAND.step);
    expect(shadeLines(cells, 3 * BAND.stepMs + BAND.stepMs - 1)).toEqual(lines); // only in steps
  });

  it('crosses past the longest line, then starts again', () => {
    const seen = [];
    for (let ms = 0; ms < 40 * BAND.stepMs; ms += BAND.stepMs) seen.push(band(shadeLines(cells, ms)[0]));
    expect(seen.some((b) => b.includes(39))).toBe(true);
    const again = seen.findIndex((b, i) => i > 0 && b.length === 0);
    expect(again).toBeGreaterThan(0);
    expect(seen.slice(again + 1).some((b) => b.length)).toBe(true);
  });
});
