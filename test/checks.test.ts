import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { checkContent, missingFromResume } from '../src/lib/checks.ts';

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
  it('reject a full-time role without month dates, since the full-time total counts months', () => {
    const c = clone();
    const att = c.timeline.chapters.flatMap((ch: any) => ch.roles).find((r: any) => r.id === 'att-tdp');
    att.period = { start: '2023' };
    expect(checkContent(c).errors).toContain('full-time role without month dates: att-tdp');
    delete att.period;
    expect(checkContent(c).errors).toContain('full-time role without month dates: att-tdp');
  });
  it('reject a skill the YAML list split at a comma inside brackets', () => {
    const c = clone();
    c.profile.skills.groups['Cloud/DevOps'] = ['Docker', 'AWS (Lambda', 'CloudTrail)'];
    expect(checkContent(c).errors).toContain('skill split at a comma (quote it in YAML): AWS (Lambda');
  });
  it('reject a bullet tag that is not on the skills list', () => {
    const c = clone();
    c.timeline.chapters[0].roles[0].highlights[0].skills = ['Pyton'];
    expect(checkContent(c).errors).toContain('skill tag not on the skills list: "Pyton" (amazon-sde2)');
  });
  it('reject a role without a type', () => {
    const c = clone();
    delete c.timeline.chapters[0].roles[0].type;
    expect(checkContent(c).errors.join()).toMatch(/schema: timeline.chapters.0.roles.0.type/);
  });
  it('reject a phone number', () => {
    const c = clone();
    c.profile.summary[0].text += ' Call (555) 123-4567';
    expect(checkContent(c).errors).toContain('private: looks like a phone number');
  });
  it('reject a phone number with no separators', () => {
    const c = clone();
    c.profile.summary[0].text += ' 5551234567';
    expect(checkContent(c).errors).toContain('private: looks like a phone number');
  });
  it('reject a street address', () => {
    const c = clone();
    c.profile.summary[0].text += ' Lives at 1200 West Maple Ave.';
    expect(checkContent(c).errors.join()).toMatch(/street address/);
  });
  it('reject an impossible month', () => {
    const c = clone();
    c.timeline.chapters[0].roles[0].period.start = '2024-13';
    expect(checkContent(c).errors.join()).toMatch(/schema/);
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
    const d = clone();
    d.profile.summary[0].text += ' Zephyrforged things.';
    expect(checkContent(d, ['Zephyrforge']).errors).toEqual([]); // part of a longer word doesn't trip it
  });
  it('reject duplicate ids', () => {
    const c = clone();
    c.timeline.chapters[1].roles[0].id = c.timeline.chapters[0].roles[0].id;
    expect(checkContent(c).errors.join()).toMatch(/duplicate id/);
  });
  it('reject a claim with no id, a repeated block id, or a block id that is also a role id', () => {
    const missing = clone();
    delete missing.timeline.chapters[0].roles[0].highlights[0].id;
    expect(checkContent(missing).errors.join()).toMatch(/schema: .*highlights\.0\.id/);
    const twice = clone();
    twice.profile.summary[1].id = twice.profile.summary[0].id;
    expect(checkContent(twice).errors.join()).toMatch(/duplicate id: summary-amazon/);
    const clash = clone();
    clash.profile.summary[0].id = 'amazon-sde1';
    expect(checkContent(clash).errors.join()).toMatch(/duplicate id: amazon-sde1/);
  });
  it("reject a project whose résumé line isn't one of its role's bullets", () => {
    const c = clone();
    c.timeline.chapters[0].roles[0].projects.find((p: { id: string }) => p.id === 'stress-testing')!.resume_line = 'sde1-runbooks';
    expect(checkContent(c).errors.join()).toMatch(/resume_line of stress-testing is not a bullet of amazon-sde2/);
  });
  it("reject a project point whose id doesn't start with its project's id", () => {
    const c = clone();
    c.timeline.chapters[0].roles[0].projects.find((p: { id: string }) => p.id === 'rules-engine')!.context.id = 'engine-context';
    expect(checkContent(c).errors.join()).toMatch(/id of a point in rules-engine doesn't start with "rules-engine-": engine-context/);
  });
});

describe('site and PDF résumé stay in step', () => {
  const tex = "\\cvitem{Cut costs 50\\% for \\$2M by shipping ``Fast Path'' -- with (ISC)\\textsuperscript{2}}";
  const withHighlight = (text: string) => {
    const c = clone();
    c.timeline.chapters = [{ ...c.timeline.chapters[0], roles: [{ ...c.timeline.chapters[0].roles[0], highlights: [{ id: 'x', text, source: 'resume' }] }] }];
    return c;
  };
  it('matches a highlight through LaTeX markup', () => {
    expect(missingFromResume(withHighlight('Cut costs 50% for $2M by shipping "Fast Path" - with (ISC)²'), tex)).toEqual([]);
  });
  it('reports a highlight the .tex lacks', () => {
    expect(missingFromResume(withHighlight('Shipped something else'), tex)).toEqual(['Shipped something else']);
  });
});
