// The chat's progress bar: paced from the eval's answer times, slow then fast, smooth, never full before the answer.
import { describe, it, expect } from 'vitest';
import { ANSWER_MS, answerMs, POSTING_CHARS, progressAt } from '../src/lib/progress.ts';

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
    expect(answerMs('Has he used Kafka?')).toBe(ANSWER_MS.question);
    expect(answerMs('x'.repeat(POSTING_CHARS))).toBe(ANSWER_MS.posting);
    for (const t of Object.values(ANSWER_MS)) expect(t.slow).toBeGreaterThan(t.typical);
  });
});
