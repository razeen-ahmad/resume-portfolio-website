// Whether the site shows a term (src/lib/on-record.ts), and the list of equivalent terms it and the search use
// (src/lib/same-terms.ts).
import { describe, it, expect } from 'vitest';
import { content } from '../src/lib/content.ts';
import { onRecord } from '../src/lib/on-record.ts';
import { otherWays, otherWaysIn, TERMS } from '../src/lib/same-terms.ts';
import { words } from '../src/lib/search.ts';

const status = (term: string) => onRecord(content, term).status;
const ids = (term: string) => { const r = onRecord(content, term); return r.status === 'shown' ? r.ids : []; };

describe('what is on record', () => {
  it('finds what answers wrongly called missing (eval, 2026-12-24)', () => {
    expect(ids('code reviews')).toContain('meta-agent-testing');
    expect(ids('TypeScript')).toContain('manual-change-monitoring-pipeline'); // by its project's tag
    expect(ids('CI/CD')).toContain('stress-testing-daily-run'); // "the deployment pipeline"
  });
  it('counts the work Razeen said shows a term no line uses (2026-12-24)', () => {
    expect(ids('developer tooling')).toContain('investigation-agent-builder');
    expect(ids('distributed systems')).toContain('stress-testing-isolation');
    expect(ids('fintech')).toContain('summary-amazon');
    expect(ids('data platforms')).toEqual(['att-ml-pipeline']);
  });
  it('tells a skill only listed from one shown in use', () => {
    expect(status('React')).toBe('listed');
    expect(status('Python')).toBe('shown');
  });
  it('finds nothing for what the site has nothing on, similar work included', () => {
    for (const t of ['Kafka', 'Kubernetes', 'Terraform', 'GraphQL', 'Redis', 'React Native', 'mobile work', 'mentoring', 'A/B testing', 'PostgreSQL']) expect([t, status(t)]).toEqual([t, 'missing']);
  });
  it('matches a one-word name with its capitals and symbols, so an ordinary word is never taken for it', () => {
    for (const t of ['Go', 'Next.js', 'C++', 'C', 'Rust']) expect([t, status(t)]).toEqual([t, 'missing']);
  });
  it('needs a phrase\'s words together, not anywhere in a line', () => {
    expect(status('design review')).toBe('shown');
    expect(status('payments testing')).toBe('missing');
  });
  it('looks past a word that adds nothing to a name or a listed term, and only there', () => {
    expect(status('CI/CD systems')).toBe('shown');
    expect(status('React in use')).toBe('listed');
    expect(status('frontend work')).toBe('missing'); // a line names a "frontend API", which isn't frontend work
    expect(status('trading systems')).toBe('missing');
  });
  it('takes one ordinary word as shown only by a skill tag that is that word', () => {
    for (const t of ['design', 'caching', 'safety', 'researchers', 'networking']) expect([t, status(t)]).toEqual([t, 'missing']);
    expect(status('observability')).toBe('shown');
    expect(status('on-call')).toBe('shown');
  });
  it('looks past words that only point: "code reviews specifically", "the TypeScript work"', () => {
    expect(status('code reviews specifically')).toBe('shown');
    expect(status('the TypeScript work')).toBe('shown');
  });
  it('leaves out what he wants, which is not work he has done', () => {
    expect(status('product engineering roles')).toBe('missing');
    expect(status('product engineering')).toBe('missing'); // his headline names it as the role he wants (2026-12-29)
  });
});

describe('equivalent terms', () => {
  it('gives the other names and kinds of a term, and nothing for part of a longer phrase', () => {
    expect(otherWays('CI/CD')).toContain('deployment pipeline');
    expect(otherWays('feature flag')).toContain('feature toggles');
    expect(otherWays('CI/CD ownership')).toEqual([]);
  });
  it('goes one way for kinds: DynamoDB shows NoSQL, but NoSQL does not show DynamoDB', () => {
    expect(otherWays('NoSQL')).toContain('DynamoDB');
    expect(otherWays('DynamoDB')).toEqual([]);
    expect(otherWays('Kubernetes')).toEqual([]);
  });
  it('finds each listed term in a longer requirement, unless the record already uses it', () => {
    expect(otherWaysIn('Networking, load balancing, CI/CD', () => false)).toContain('deployment pipeline');
    expect(otherWaysIn('Networking, load balancing, CI/CD', (n) => n === words('CI/CD').join(' '))).toEqual([]);
  });
  it('names each term in one entry only', () => {
    const names = TERMS.flatMap((t) => t.same.map((s) => words(s).join(' ')));
    expect(names.filter((n, i) => names.indexOf(n) !== i)).toEqual([]);
  });
});
