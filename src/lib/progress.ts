// The chat's progress bar while an answer is written (Razeen, 2026-12-10). The chat sends nothing until the answer
// is done, so the bar is paced from the eval's answer times: slow at first and faster toward the expected time,
// then creeping on, never full, until the answer arrives (interfacelineage.com/progress-bar; Harrison et al.).

/**
 * How long an answer usually takes: 9 in 10 of the eval's answers were done by then (2026-12-10, 60 answers). Most
 * answers land before the bar slows, so the bar finishes fast; only the slowest see it creep.
 */
export const EXPECTED_MS = { question: 11_000, posting: 26_000 } as const;

/** A question this long is taken for a pasted job posting: the eval's postings are 2,000+ characters, its questions under 100. */
export const POSTING_CHARS = 1_000;

export const expectedMs = (question: string) => (question.length >= POSTING_CHARS ? EXPECTED_MS.posting : EXPECTED_MS.question);

/**
 * How full the bar is `ms` into a wait expected to take `expectedMs`, from 0 to 1. Razeen writes this (2026-12-10);
 * test/progress.test.ts says what it must do. Until then the bar stays empty.
 */
export function progressAt(ms: number, expectedMs: number): number {
  void ms;
  void expectedMs;
  return 0;
}
