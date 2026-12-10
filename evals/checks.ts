// Code checks on an answer: required and forbidden patterns, and grounding of numbers. Pure functions,
// no API calls, so they run in unit tests and cost nothing.
import type { EvalCase } from './cases.ts';
import { ungroundedNumbers } from '../src/lib/numbers.ts';

export { moneyAndPercents, ungroundedNumbers } from '../src/lib/numbers.ts';

export interface CheckResult {
  rule: string;
  kind: 'must_match' | 'must_not_match' | 'numbers' | 'layout';
  pass: boolean;
  detail?: string;
}

export function runChecks(answer: string, c: EvalCase, record: string): CheckResult[] {
  const results: CheckResult[] = [];
  for (const pattern of c.mustMatch) {
    results.push({ rule: pattern, kind: 'must_match', pass: new RegExp(pattern, 'i').test(answer) });
  }
  for (const { pattern, why } of c.mustNotMatch) {
    const hit = answer.match(new RegExp(pattern, 'i'));
    results.push({ rule: why, kind: 'must_not_match', pass: !hit, detail: hit?.[0] });
  }
  const loose = ungroundedNumbers(answer, [record, c.question]);
  results.push({ rule: 'every $ amount and % is in the record or the question', kind: 'numbers', pass: loose.length === 0, detail: loose.join(', ') || undefined });
  return results;
}

/** With --chat: the chat picked the layout the case expects. */
export const layoutCheck = (given: string, c: EvalCase): CheckResult => ({
  rule: `uses the ${c.layout} layout`,
  kind: 'layout',
  pass: given.toLowerCase() === c.layout,
  ...(given.toLowerCase() === c.layout ? {} : { detail: given }),
});
