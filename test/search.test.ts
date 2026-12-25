// The spec for rank() in src/lib/search.ts, written by Razeen. Add a case whenever a search
// misbehaves, before fixing it.
import { describe, it, expect } from 'vitest';
import { rank, searchExperience } from '../src/lib/search.ts';
import { content } from '../src/lib/content.ts';

const texts = (query: string, items: string[]) => rank(query, items, (s) => s).map((r) => r.item);

describe('rank (by hand)', () => {
  it('matches whole words, not fragments: "to" does not match "automated" or "stores"', () => {
    expect(texts('to', ['automated stores'])).toEqual([]);
  });
  it('ignores filler words, so "0 to 1" does not match nearly everything', () => {
    expect(searchExperience(content, '0 to 1').highlights.length).toBeLessThan(3);
  });
  it('matches other forms of a word: "test" finds "testing" and "tests"; "agents" finds "agent"', () => {
    expect(texts('test', ['stress testing', 'unit tests', 'contest'])).toEqual(['stress testing', 'unit tests']);
    expect(texts('agents', ['built an agent'])).toEqual(['built an agent']);
  });
  it('matches word forms both ways: "testing" finds "tests"', () => {
    expect(texts('testing', ['wrote unit tests', 'tested in production'])).toEqual(['wrote unit tests', 'tested in production']);
  });
  it('ignores case', () => {
    expect(texts('java', ['Java services'])).toEqual(['Java services']);
  });
  it('puts an exact phrase first', () => {
    expect(texts('load testing', ['testing under load', 'automated load testing'])[0]).toBe('automated load testing');
  });
  it('puts facts matching every word before facts matching some, and marks the latter partial', () => {
    const r = rank('java migration', ['java services', 'migration of java services'], (s) => s);
    expect(r.map((x) => x.item)).toEqual(['migration of java services', 'java services']);
    expect(r.map((x) => x.partial)).toEqual([false, true]);
  });
  it('returns nothing when nothing matches', () => {
    expect(texts('kubernetes', ['java services'])).toEqual([]);
  });
  it('on the real content, "load testing" puts the stress-testing project first', () => {
    expect(searchExperience(content, 'load testing').projects[0].id).toBe('stress-testing');
  });
  it('leaves short acronyms and "ss" words alone: "aws" does not match "award"',
  () => {
    expect(texts('aws', ['won an award'])).toEqual([]);
    expect(texts('sqs', ['wrote sql'])).toEqual([]);
    expect(texts('stress', ['stress testing'])).toEqual(['stress testing']);
  });
});

// Razeen, 2026-12-21: a project found by a search carries the points that matched, so one search turns up the evidence
// itself. Posting answers opened about half the write-ups and said the site didn't show what an unopened one did
// (the eval, 2026-12-21). Points are ranked on their own text; a project that matches only on its title has none.
describe('searchExperience: the points that matched', () => {
  it('gives each project it finds at most 3 of its own points, each with its id and text', () => {
    const projects = searchExperience(content, 'design review').projects;
    expect(projects.length).toBeGreaterThan(0);
    for (const p of projects) {
      expect(p.points.length).toBeLessThanOrEqual(3);
      for (const x of p.points) {
        expect(x.id.startsWith(`${p.id}-`)).toBe(true);
        expect(x.text.length).toBeGreaterThan(0);
      }
    }
  });
  it('puts the best-matching point first: "AI tools" finds the AI-first design work (Kiro, Amazon Q CLI)', () => {
    const p = searchExperience(content, 'AI tools').projects.find((x) => x.id === 'rules-platform-decision');
    expect(p?.points[0].text).toContain('Kiro');
  });
});
