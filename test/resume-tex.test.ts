// The PDF résumé versions: their LaTeX, and the content checks that keep each one whole.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { checkContent, plainWords } from '../src/lib/checks.ts';
import { content } from '../src/lib/content.ts';
import { PDF_NAME } from '../src/lib/resume-config.ts';
import { escapeTex, versionTex } from '../src/lib/resume-tex.ts';

const template = readFileSync('resume/websiteresume.tex', 'utf8');
const versions = content.resumes.versions;
const bullets = (tex: string) => tex.split('\n').filter((l) => l.trim().startsWith('\\cvitem{'));
const without = (tex: string) => tex.split('\n').filter((l) => !/^\s*\\cv(item|skill)\{/.test(l)).map((l) => l.trimEnd()).join('\n');

describe('versionTex', () => {
  it.each(versions.map((v) => [v.id, v] as const))('%s has its own lines in its own order, and nothing else changed', (_, v) => {
    const tex = versionTex(content, v, template);
    const text = new Map([...content.resumes.lines, ...content.timeline.chapters.flatMap((ch) => ch.roles.flatMap((r) => r.highlights))].map((l) => [l.id, l.text]));
    const wanted = [...content.timeline.chapters.flatMap((ch) => ch.roles).flatMap((r) => v.roles[r.id] ?? []), ...v.earlier, 'portfolio-site-chat', 'portfolio-site-cost'];
    const got = bullets(tex).map(plainWords);
    expect(got).toHaveLength(wanted.length);
    wanted.forEach((id, i) => expect(got[i]).toContain(plainWords(text.get(id)!)));
    // The heading, employers, dates and education are the template's, line for line.
    expect(without(tex)).toBe(without(template));
    const skills = [...tex.matchAll(/\\cvskill\{([^}]+)\}/g)].map((m) => m[1]);
    expect(skills).toEqual(v.skills);
  });

  // Product engineering is the standard résumé (Razeen, 2026-12-28), and the site's page shows the same bullets in order.
  it('keeps the product version, the standard PDF and the site the same', () => {
    const product = versions.find((v) => v.id === 'product-engineering')!;
    expect(bullets(versionTex(content, product, template)).map((l) => l.trim())).toEqual(bullets(template).map((l) => l.trim()));
    const site = content.timeline.chapters.flatMap((ch) => ch.roles.map((r) => [r.id, r.highlights.filter((h) => h.pdf !== false).map((h) => h.id)] as const));
    for (const [role, ids] of site) if (product.roles[role]) expect(ids).toEqual(product.roles[role]);
  });

  it("lists only skills that are on the site's list", () => {
    const site = Object.values(content.profile.skills.groups).flat().join(', ');
    const skills = [...template.matchAll(/\\cvskill\{[^}]+\}\{([^}]+)\}/g)].flatMap((m) => m[1].split(/[,()]/)).map((s) => s.trim()).filter(Boolean);
    expect(skills.length).toBeGreaterThan(20);
    expect(skills.filter((s) => !site.includes(s))).toEqual([]);
  });

  it("stops when a version doesn't list each of the template's skill lines once", () => {
    const v = versions[0];
    for (const skills of [v.skills.slice(1), [v.skills[0], ...v.skills.slice(0, -1)]]) {
      expect(() => versionTex(content, { ...v, skills }, template)).toThrow(/skills don't match/);
    }
  });

  it('downloads under one name, sent by the server too', () => {
    const names = [...readFileSync('public/_headers', 'utf8').matchAll(/filename="([^"]+)"/g)].map((m) => m[1]);
    expect(names).toEqual([PDF_NAME, PDF_NAME]);
  });

  it('stops when the template has no bullet for a line on the site', () => {
    const cut = template.split('\n').filter((l) => !l.includes('duplicate payment')).join('\n');
    expect(() => versionTex(content, versions[0], cut)).toThrow(/no bullet in the template for sde1-duplicate-payment/);
  });

  it('escapes what LaTeX would read as a command, and refuses the rest', () => {
    expect(escapeTex('Cut $2M & 30% of #1_x')).toBe('Cut \\$2M \\& 30\\% of \\#1\\_x');
    expect(() => escapeTex('\\input{private}')).toThrow(/can't set this line/);
    expect(escapeTex('an "Invent and Simplify" award')).toBe("an ``Invent and Simplify'' award");
  });
});

describe('checks on the versions', () => {
  const errors = (change: (c: any) => void) => {
    const c = structuredClone(content) as any;
    change(c.resumes);
    return checkContent(c).errors.join('\n');
  };
  const pdfLine = () => ({ id: 'pdf-line', role: 'amazon-sde2', text: 'Built it', from: ['meta-agent-base'], retells: ['sde2-meta-agent'], source: 'razeen' });
  it('passes as written', () => expect(errors(() => {})).toBe(''));
  it('gives each version its own address, which does not name it', () => {
    expect(errors((r) => (r.versions[0].file = r.versions[1].file))).toMatch(/another version has the file/);
    expect(errors((r) => (r.versions[0].file = 'ai'))).toMatch(/schema/);
  });
  it('keeps every full-time job', () => {
    expect(errors((r) => delete r.versions[0].roles['att-tdp'])).toMatch(/no lines for att-tdp/);
    expect(errors((r) => (r.versions[0].roles['amazon-sde1'] = []))).toMatch(/schema/);
  });
  it('keeps a line under its own job', () => {
    expect(errors((r) => r.versions[0].roles['att-tdp'].push('sde1-runbooks'))).toMatch(/sde1-runbooks is not a line of att-tdp/);
    expect(errors((r) => r.versions[0].earlier.push('nope'))).toMatch(/nope is not an earlier-experience line/);
  });
  it('tells each story once', () => {
    expect(errors((r) => { r.lines = [pdfLine()]; r.versions[0].roles['amazon-sde2'].push('pdf-line'); })).toMatch(/pdf-line and sde2-meta-agent tell the same story/);
    expect(errors((r) => r.versions[0].earlier.push('intern-aggregation-tool'))).toMatch(/intern-aggregation-tool is used twice/);
  });
  it('rests every line on facts from the site', () => {
    expect(errors((r) => (r.lines = [{ ...pdfLine(), from: ['made-up'] }]))).toMatch(/rests on a fact that isn't on the site: made-up/);
  });
});
