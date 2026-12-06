// The spec for rank() in src/lib/search.ts. Razeen writes rank() by hand; when it's done, change
// `describe.skip` to `describe` and make these pass. Add cases if you find more.
import { describe, it, expect } from 'vitest';
import { rank, searchExperience } from '../src/lib/search.ts';
import { content } from '../src/lib/content.ts';

const texts = (query: string, items: string[]) => rank(query, items, (s) => s).map((r) => r.item);

describe.skip('rank (by hand)', () => {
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
});
