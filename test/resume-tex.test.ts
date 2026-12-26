// The PDF résumé versions: their LaTeX, and the content checks that keep each one whole.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { checkContent, plainWords } from '../src/lib/checks.ts';
import { content } from '../src/lib/content.ts';
import { escapeTex, versionTex } from '../src/lib/resume-tex.ts';

const template = readFileSync('resume/websiteresume.tex', 'utf8');
const versions = content.resumes.versions;
const bullets = (tex: string) => tex.split('\n').filter((l) => l.trim().startsWith('\\cvitem{'));
const without = (tex: string) => tex.split('\n').filter((l) => !/^\s*\\cv(item|skill)\{/.test(l)).map((l) => l.trimEnd()).join('\n');

describe('versionTex', () => {
  it.each(versions.map((v) => [v.id, v] as const))('%s has its own lines in its own order, and nothing else changed', (_, v) => {
    const tex = versionTex(content, v, template);
    const text = new Map([...content.resumes.lines, ...content.timeline.chapters.flatMap((ch) => ch.roles.flatMap((r) => r.highlights))].map((l) => [l.id, l.text]));
    const wanted = [...content.timeline.chapters.flatMap((ch) => ch.roles).flatMap((r) => v.roles[r.id] ?? []), ...v.earlier];
    const got = bullets(tex).map(plainWords);
    expect(got).toHaveLength(wanted.length);
    wanted.forEach((id, i) => expect(got[i]).toContain(plainWords(text.get(id)!)));
    // The heading, employers, dates and education are the template's, line for line.
    expect(without(tex)).toBe(without(template));
    const skills = [...tex.matchAll(/\\cvskill\{([^}]+)\}/g)].map((m) => m[1]);
    expect(skills).toEqual(v.skills);
  });

  it('stops when the template has no bullet for a line on the site', () => {
    const cut = template.split('\n').filter((l) => !l.includes('duplicate payment')).join('\n');
    expect(() => versionTex(content, versions[0], cut)).toThrow(/no bullet in the template for sde1-duplicate-payment/);
  });

  it('escapes what LaTeX would read as a command, and refuses the rest', () => {
    expect(escapeTex('Cut $2M & 30% of #1_x')).toBe('Cut \\$2M \\& 30\\% of \\#1\\_x');
    expect(() => escapeTex('\\input{private}')).toThrow(/can't set this line/);
  });
});

describe('checks on the versions', () => {
  const errors = (change: (c: any) => void) => {
    const c = structuredClone(content) as any;
    change(c.resumes);
    return checkContent(c).errors.join('\n');
  };
  it('passes as written', () => expect(errors(() => {})).toBe(''));
  it('keeps every full-time job', () => {
    expect(errors((r) => delete r.versions[0].roles['att-tdp'])).toMatch(/no lines for att-tdp/);
    expect(errors((r) => (r.versions[0].roles['amazon-sde1'] = []))).toMatch(/schema/);
  });
  it('keeps a line under its own job', () => {
    expect(errors((r) => r.versions[0].roles['att-tdp'].push('sde1-runbooks'))).toMatch(/sde1-runbooks is not a line of att-tdp/);
    expect(errors((r) => r.versions[0].earlier.push('nope'))).toMatch(/nope is not an earlier-experience line/);
  });
  it('tells each story once', () => {
    expect(errors((r) => r.versions[0].roles['amazon-sde2'].push('sde2-meta-agent'))).toMatch(/pdf-assistant-hours and sde2-meta-agent tell the same story/);
    expect(errors((r) => r.versions[0].earlier.push('usbank-compliance'))).toMatch(/usbank-compliance is used twice/);
  });
  it('rests every line on facts from the site, and lists every skill group', () => {
    expect(errors((r) => (r.lines[0].from = ['made-up']))).toMatch(/rests on a fact that isn't on the site: made-up/);
    expect(errors((r) => r.versions[0].skills.pop())).toMatch(/skills must list each group once/);
  });
});
