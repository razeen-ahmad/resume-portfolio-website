// Checks project drafts (.private/drafts/*.yaml, or the folder given) without touching content/ or
// generated/: each draft goes into an in-memory copy of the timeline, under its role, and runs the same
// checks as `npm run content`. Then all drafts go in together, to catch ids that collide across drafts.
// A draft is a YAML list of Project entries. Its role is the one holding its `resume_line`; a draft
// with no résumé bullet names its role in a comment line: `# role: <role-id>`.
import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parse } from 'yaml';
import { checkContent, checkPrivateText } from '../src/lib/checks.ts';
import { loadPrivateTerms } from './private-terms.ts';

const dir = resolve(process.argv[2] ?? new URL('../.private/drafts', import.meta.url).pathname);
const read = (f: string) => parse(readFileSync(new URL(`../content/${f}`, import.meta.url), 'utf8'));
const privateTerms = loadPrivateTerms();

type Raw = { profile: any; timeline: any; resumes: any };
const fresh = (): Raw => ({ profile: read('profile.yaml'), timeline: read('timeline.yaml'), resumes: read('resumes.yaml') });
const roles = (raw: Raw): any[] => raw.timeline.chapters.flatMap((ch: any) => ch.roles);

function place(raw: Raw, file: string, text: string): string[] {
  const projects = parse(text);
  if (!Array.isArray(projects)) return [`${file}: not a YAML list of projects`];
  const named = text.match(/^#\s*role:\s*([a-z0-9-]+)/m)?.[1];
  const errors: string[] = [];
  for (const p of projects) {
    const role = roles(raw).find((r) => (p.resume_line ? (r.highlights ?? []).some((h: any) => h.id === p.resume_line) : r.id === named));
    if (!role) {
      errors.push(`${file}: no role for ${p.id} (its resume_line matches no bullet, or it needs a "# role: <role-id>" line)`);
      continue;
    }
    (role.projects ??= []).push(p);
    // The build says only that a private term is present; name the point, so it can be found.
    const allowed = raw.profile.contact?.email ?? '';
    for (const c of [p.context, ...(p.sections ?? []).flatMap((s: any) => s.points ?? [])]) {
      if (c?.text && checkPrivateText(c.text, allowed, privateTerms).length) errors.push(`${file}: private text in ${c.id}`);
    }
  }
  return errors;
}

const files = readdirSync(dir).filter((f) => f.endsWith('.yaml')).sort();
const all = fresh();
let failed = false;
for (const f of files) {
  const text = readFileSync(join(dir, f), 'utf8');
  const raw = fresh();
  const errors = [...place(raw, f, text), ...checkContent(raw, privateTerms).errors.map((e) => `${f}: ${e}`)];
  place(all, f, text);
  console.log(errors.length ? errors.join('\n') : `${f}: ok`);
  failed ||= errors.length > 0;
}
const together = checkContent(all, privateTerms).errors;
if (together.length) console.log(`all drafts together:\n  ${together.join('\n  ')}`);
if (failed || together.length) process.exit(1);
console.log(`${files.length} drafts ok, alone and together (${privateTerms.length} private terms checked)`);
