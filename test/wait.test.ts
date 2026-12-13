// What the chat page says while an answer is written (Razeen's rules, 2026-12-11): each lookup's phrase shows once,
// oldest first, ahead of the fixed phrases; the fixed phrases loop in random order, never the same twice in a row; past
// the slow point, the slow phrases take over, starting with the one that says this one is slow.
import { describe, it, expect } from 'vitest';
import { STEP_MAX_CHARS, STEP_MAX_WORDS } from '../src/lib/chat-config.ts';
import { content } from '../src/lib/content.ts';
import { allProjects } from '../src/lib/lookups.ts';
import { nextPhrase, stepPhrase } from '../src/lib/wait.ts';

const LISTS = { phrases: ['A', 'B', 'C'], slowPhrases: ['Slow', 'S2', 'S3'] };
const RANDOM = [0, 0.3, 0.6, 0.99];
const next = (steps: string[], shown: string[], slow = false, random = 0) => nextPhrase({ steps, shown, slow }, LISTS, random);

describe('the next phrase while an answer is written', () => {
  it('starts with a fixed phrase, picked by the random number in list order', () => {
    expect(next([], [], false, 0)).toBe('A');
    expect(next([], [], false, 0.5)).toBe('B');
    expect(next([], [], false, 0.99)).toBe('C');
  });

  it("shows a lookup's phrase ahead of the fixed phrases", () => {
    for (const r of RANDOM) expect(next(['Searching X'], ['A'], false, r)).toBe('Searching X');
  });

  it('shows the lookups oldest first, whatever the random number', () => {
    for (const r of RANDOM) {
      expect(next(['X', 'Y'], ['A'], false, r)).toBe('X');
      expect(next(['X', 'Y'], ['A', 'X'], false, r)).toBe('Y');
    }
  });

  it('shows lookups that arrive while others wait, after them', () => {
    for (const r of RANDOM) {
      expect(next(['X', 'Y', 'Z'], ['A', 'X'], false, r)).toBe('Y');
      expect(next(['X', 'Y', 'Z'], ['A', 'X', 'Y'], false, r)).toBe('Z');
    }
  });

  it('never shows a lookup twice, even when the same lookup runs twice', () => {
    for (const r of RANDOM) expect(LISTS.phrases).toContain(next(['X', 'X'], ['A', 'X'], false, r));
    for (const r of RANDOM) expect(LISTS.phrases).toContain(next(['X'], ['X', 'A', 'B', 'C'], false, r));
  });

  it('goes back to the fixed phrases once every lookup is shown', () => {
    expect(next(['X', 'Y'], ['A', 'X', 'Y'], false, 0)).toBe('A');
  });

  it('never shows the same fixed phrase twice in a row', () => {
    for (const r of RANDOM) expect(next([], ['B'], false, r)).not.toBe('B');
    expect(next([], ['B'], false, 0)).toBe('A');
    expect(next([], ['B'], false, 0.99)).toBe('C');
  });

  it('loops the fixed phrases: one shown before can show again', () => {
    expect(next([], ['A', 'B', 'C'], false, 0)).toBe('A');
  });

  it('may show any fixed phrase after a lookup', () => {
    expect(next(['X'], ['A', 'X'], false, 0)).toBe('A');
  });

  it('past the slow point, first says this one is slow', () => {
    for (const r of RANDOM) expect(next([], ['A', 'B'], true, r)).toBe('Slow');
  });

  it('then loops the slow phrases, never the first ones, never the same twice in a row', () => {
    for (const r of RANDOM) {
      const phrase = next([], ['A', 'Slow'], true, r);
      expect(LISTS.slowPhrases).toContain(phrase);
      expect(phrase).not.toBe('Slow');
    }
    expect(next([], ['A', 'Slow', 'S2'], true, 0)).toBe('Slow');
  });

  it("still shows a lookup's phrase ahead of the slow phrases, then says this one is slow", () => {
    expect(next(['X'], ['A'], true)).toBe('X');
    expect(next(['X'], ['A', 'X'], true)).toBe('Slow');
  });
});

describe("a lookup's phrase", () => {
  const step = (name: string, input: unknown = {}) => stepPhrase(content, name, input);

  it('says what each tool looks at, in the present tense (Razeen, 2026-12-11)', () => {
    expect(step('find_experience', { query: 'payments' })).toBe('Searching his experience for “payments”…');
    expect(step('get_project', { id: 'stress-testing' })).toBe('Opening the stress testing project…');
    expect(step('get_resume')).toBe('Reading his résumé…');
    expect(step('get_profile')).toBe('Checking his profile…');
    expect(step('get_contact')).toBe('Looking up how to reach him…');
  });

  it('is at most 8 words, cutting long search words and marking the cut (Razeen, 2026-12-12)', () => {
    expect(step('find_experience', { query: 'large scale distributed systems with strict latency budgets' })).toBe(
      'Searching his experience for “large scale distributed systems…”…',
    );
    expect(step('find_experience', { query: 'distributed systems at scale' })).toBe('Searching his experience for “distributed systems at scale”…');
    expect(step('find_experience', { query: '  on-call\n rotations ' })).toBe('Searching his experience for “on-call rotations”…');
    const long = 'one two three four five six seven eight nine';
    const phrases = [
      step('find_experience', { query: long }),
      ...allProjects(content).map(({ project }) => step('get_project', { id: project.id })),
      ...['get_resume', 'get_profile', 'get_contact'].map((name) => step(name)),
    ];
    for (const p of phrases) expect(p!.split(/\s+/).length, p).toBeLessThanOrEqual(STEP_MAX_WORDS);
    for (const p of phrases) expect([...p!].length, p).toBeLessThanOrEqual(STEP_MAX_CHARS);
  });

  it('is at most 70 characters, so one long word or a language without spaces is cut too (review, 2026-12-12)', () => {
    const japanese = '分散システム大規模トラフィック処理とレイテンシ最適化の経験について詳しく教えてください'.repeat(3);
    const url = `https://example.com/${'a'.repeat(150)}`;
    const words = 'internationalization observability instrumentation reliability';
    for (const query of [japanese, url, words]) {
      const p = step('find_experience', { query })!;
      expect([...p].length, p).toBeLessThanOrEqual(STEP_MAX_CHARS);
      expect(p.startsWith('Searching his experience for “'), p).toBe(true);
      expect(p.endsWith('…”…'), p).toBe(true);
    }
    expect(step('find_experience', { query: words })).toBe('Searching his experience for “internationalization observability…”…');
    expect(step('find_experience', { query: '🙂'.repeat(60) })).toMatch(/^Searching his experience for “(🙂)+…”…$/u); // never half an emoji
  });

  it("gives no phrase for a lookup it can't name: an unknown project or tool, or missing search words", () => {
    for (const [name, input] of [
      ['get_project', { id: 'nope' }],
      ['get_project', {}],
      ['find_experience', { query: '  ' }],
      ['find_experience', null],
      ['delete_everything', {}],
      ['StructuredOutput', { on_topic: true }],
    ] as const) expect(step(name, input)).toBeUndefined();
  });
});
