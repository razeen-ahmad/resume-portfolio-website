import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { checkContent } from '../src/lib/checks.ts';

const real = JSON.parse(readFileSync(new URL('../generated/content.json', import.meta.url), 'utf8'));
const clone = () => structuredClone(real);

describe('content checks', () => {
  it('pass on the real content', () => {
    expect(checkContent(real).errors).toEqual([]);
  });
  it('reject a claim with no source', () => {
    const c = clone();
    delete c.timeline.chapters[0].roles[0].highlights[0].source;
    expect(checkContent(c).errors.join()).toMatch(/schema/);
  });
  it('reject a phone number', () => {
    const c = clone();
    c.profile.summary[0].text += ' Call (555) 123-4567';
    expect(checkContent(c).errors).toContain('private: looks like a phone number');
  });
  it('reject any email other than the public one', () => {
    const c = clone();
    c.profile.summary[0].text += ' me@gmail.com';
    expect(checkContent(c).errors.join()).toMatch(/email address/);
  });
  it('reject a private term, matching whole words only', () => {
    const c = clone();
    c.profile.summary[0].text += ' Ran on Zephyrforge.';
    expect(checkContent(c, ['Zephyrforge']).errors).toHaveLength(1);
    expect(checkContent(real, ['ZAP']).errors).toEqual([]); // "databases" etc. don't trip it
  });
  it('reject duplicate ids', () => {
    const c = clone();
    c.timeline.chapters[1].roles[0].id = c.timeline.chapters[0].roles[0].id;
    expect(checkContent(c).errors.join()).toMatch(/duplicate id/);
  });
});
