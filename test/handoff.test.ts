import { describe, expect, it } from 'vitest';
import { content } from '../src/lib/content.ts';
import { HANDOFF_KEY, saveHandoff, takeHandoff } from '../src/lib/handoff.ts';
import { POSTING_CHARS } from '../src/lib/resume-config.ts';

function tab() {
  const kept = new Map<string, string>();
  const store = { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) };
  return { kept, open: () => store };
}
const blocked = () => {
  throw new Error('SecurityError');
};

describe('handing a posting to the chat', () => {
  // The privacy page says the posting is deleted as soon as the Ask page reads it.
  it('hands it over once, and leaves nothing behind', () => {
    const t = tab();
    expect(saveHandoff(t.open, { posting: 'Engineer\n“Résumé” ✓', file: 'a' })).toBe(true);
    expect(takeHandoff(t.open)).toEqual({ posting: 'Engineer\n“Résumé” ✓', file: 'a' });
    expect(t.kept.size).toBe(0);
    expect(takeHandoff(t.open)).toBeNull();
  });
  it('carries every version, the standard résumé, and the longest posting', () => {
    for (const file of [null, ...content.resumes.versions.map((v) => v.file)]) {
      const t = tab();
      const h = { posting: 'x'.repeat(POSTING_CHARS), file };
      saveHandoff(t.open, h);
      expect(takeHandoff(t.open)).toEqual(h);
    }
  });
  it('turns down, and deletes, anything else', () => {
    for (const saved of ['not json', 'null', '{}', '{"posting":" ","file":null}', '{"posting":"x"}', '{"posting":"x","file":"../a"}', JSON.stringify({ posting: 'x'.repeat(POSTING_CHARS + 1), file: null })]) {
      const t = tab();
      t.kept.set(HANDOFF_KEY, saved);
      expect(takeHandoff(t.open), saved.slice(0, 40)).toBeNull();
      expect(t.kept.size).toBe(0);
    }
  });
  it('gives up quietly when the browser blocks storage', () => {
    expect(saveHandoff(blocked, { posting: 'x', file: null })).toBe(false);
    expect(takeHandoff(blocked)).toBeNull();
  });
});
