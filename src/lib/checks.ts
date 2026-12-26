import { blocks } from './blocks.ts';
import { allProjects } from './lookups.ts';
import { Content } from './schema.ts';
import { countable } from './dates.ts';
import { findSkill, listedSkills } from './skills.ts';

// Checks that run on every build. A failure stops the build, so nothing unchecked ships.
export function checkContent(raw: unknown, privateTerms: string[] = []): { content: Content; errors: string[] } {
  const parsed = Content.safeParse(raw);
  if (!parsed.success) {
    return {
      content: undefined as never,
      errors: parsed.error.issues.map((i) => `schema: ${i.path.join('.')}: ${i.message}`),
    };
  }
  const content = parsed.data;
  const errors: string[] = [];

  // Unique ids across chapters, roles, projects and blocks: they share the pages' anchors, and a citation
  // must point to exactly one place.
  const seen = new Set<string>();
  const structure = content.timeline.chapters.flatMap((ch) => [ch.id, ...ch.roles.flatMap((r) => [r.id, ...r.projects.map((p) => p.id)])]);
  for (const id of [...structure, ...blocks(content).map((b) => b.id)]) {
    if (seen.has(id)) errors.push(`duplicate id: ${id}`);
    seen.add(id);
  }

  // A project's résumé line must be one of its own role's bullets, or its points would link somewhere else.
  // Its context and points carry its id as a prefix (Razeen, 2026-12-21), so each is unique by construction and
  // reads as its project's in an anchor.
  for (const { role, project } of allProjects(content)) {
    if (project.resume_line && !role.highlights.some((h) => h.id === project.resume_line)) {
      errors.push(`resume_line of ${project.id} is not a bullet of ${role.id}: ${project.resume_line}`);
    }
    for (const x of [project.context, ...project.sections.flatMap((s) => s.points)]) {
      if (!x.id.startsWith(`${project.id}-`)) errors.push(`id of a point in ${project.id} doesn't start with "${project.id}-": ${x.id}`);
    }
  }

  // A skill with commas inside brackets must be quoted in YAML, or the list splits it: "AWS (Lambda" and "CloudTrail)".
  for (const skill of Object.values(content.profile.skills.groups).flat()) {
    if ((skill.match(/\(/g) ?? []).length !== (skill.match(/\)/g) ?? []).length) errors.push(`skill split at a comma (quote it in YAML): ${skill}`);
  }

  // A bullet's skill tags must name skills on the list (a typo would drop the evidence without a word).
  const listed = listedSkills(content);
  for (const r of content.timeline.chapters.flatMap((ch) => ch.roles)) {
    for (const tag of r.highlights.flatMap((h) => h.skills)) {
      if (!findSkill(listed, tag)) errors.push(`skill tag not on the skills list: "${tag}" (${r.id})`);
    }
  }

  // The full-time total counts months, so every full-time role needs its own YYYY-MM dates.
  for (const r of content.timeline.chapters.flatMap((ch) => ch.roles)) {
    if (r.type === 'full-time' && !(r.period && countable(r.period))) errors.push(`full-time role without month dates: ${r.id}`);
  }

  errors.push(...checkResumes(content));
  errors.push(...checkPrivateText(JSON.stringify(content), content.profile.contact.email, privateTerms));
  return { content, errors };
}

// A PDF résumé made for one kind of role: every full-time job keeps at least one line, each line sits under its own
// job, no story is told twice, and every skill group is there (Razeen, 2026-12-25). Education needs no check: it comes
// from the template, which a version can't change.
function checkResumes(content: Content): string[] {
  const errors: string[] = [];
  const { lines, versions } = content.resumes;
  const roles = content.timeline.chapters.flatMap((ch) => ch.roles);
  const facts = new Set(blocks(content).map((b) => b.id));
  const roleOf = new Map([...roles.flatMap((r) => r.highlights.map((h) => [h.id, r.id] as const)), ...lines.map((l) => [l.id, l.role] as const)]);
  const seen = new Set<string>();
  for (const l of lines) {
    if (facts.has(l.id) || seen.has(l.id)) errors.push(`duplicate id: ${l.id}`);
    seen.add(l.id);
    if (!roles.some((r) => r.id === l.role)) errors.push(`${l.id}: no job "${l.role}"`);
    for (const f of l.from) if (!facts.has(f)) errors.push(`${l.id} rests on a fact that isn't on the site: ${f}`);
    for (const r of l.retells) if (!roleOf.has(r)) errors.push(`${l.id} retells an unknown line: ${r}`);
  }
  const fullTime = roles.filter((r) => r.type === 'full-time').map((r) => r.id);
  const groups = Object.keys(content.profile.skills.groups);
  for (const v of versions) {
    const say = (e: string) => errors.push(`résumé version ${v.id}: ${e}`);
    if (seen.has(v.id)) errors.push(`duplicate id: ${v.id}`);
    seen.add(v.id);
    for (const r of fullTime) if (!v.roles[r]) say(`no lines for ${r}`);
    for (const [role, ids] of Object.entries(v.roles)) {
      if (!fullTime.includes(role)) say(`not a full-time job: ${role}`);
      for (const id of ids) if (roleOf.get(id) !== role) say(`${id} is not a line of ${role}`);
    }
    for (const id of v.earlier) if (!roleOf.has(id) || fullTime.includes(roleOf.get(id)!)) say(`${id} is not an earlier-experience line`);
    const used = [...Object.values(v.roles).flat(), ...v.earlier];
    for (const id of new Set(used.filter((id, i) => used.indexOf(id) !== i))) say(`${id} is used twice`);
    for (const l of lines) if (used.includes(l.id)) for (const r of l.retells) if (used.includes(r)) say(`${l.id} and ${r} tell the same story`);
    if ([...v.skills].sort().join() !== [...groups].sort().join()) say(`skills must list each group once: ${groups.join(', ')}`);
  }
  return errors;
}

// Nothing private: phone numbers, street addresses, email addresses other than the public one, or
// any term in .private-terms (a local, uncommitted list: internal system names, zip code, etc.).
// Shared by the content build and the résumé PDF build.
export function checkPrivateText(text: string, allowedEmail: string, privateTerms: string[]): string[] {
  const errors: string[] = [];
  if (/(\+?1[\s.-]?)?\(?\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}/.test(text) || /(?<![\d.])\+?\d{10,11}(?![\d.])/.test(text)) {
    errors.push('private: looks like a phone number');
  }
  if (/\b\d{1,6}\s+(?:[A-Z][\w.]*\s+){1,3}(?:St|Street|Ave|Avenue|Rd|Road|Blvd|Boulevard|Dr|Drive|Ln|Lane|Ct|Court)\b/.test(text)) {
    errors.push('private: looks like a street address');
  }
  for (const m of text.match(/[\w.+-]+@[\w-]+\.[\w.]+/g) ?? []) {
    if (m.toLowerCase() !== allowedEmail.toLowerCase()) errors.push(`private: email address ${m}`);
  }
  for (const term of privateTerms) {
    if (new RegExp(`\\b${term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(text)) {
      errors.push('private: contains a term from .private-terms');
    }
  }
  return errors;
}

/** A line's words alone, whether it comes from the content or from the LaTeX, so the two can be compared. */
export const plainWords = (s: string) =>
  s
    .replace(/\\(?:textbf|textit|textsuperscript)\{([^}]*)\}/g, '$1')
    .replace(/\\([$%&])/g, '$1')
    .replace(/``|''/g, '"')
    .replace(/²/g, '2')
    .toLowerCase()
    .replace(/[^a-z0-9$%]+/g, ' ')
    .trim();

// The site and the PDF résumé must not drift: every highlight on the site has to appear, word for
// word, in the LaTeX source. Returns the highlights that don't. Text is compared after undoing
// LaTeX markup (\$, \textbf{…}, ``quotes'', --) and ignoring case and punctuation.
export function missingFromResume(content: Content, tex: string): string[] {
  const source = plainWords(tex);
  return content.timeline.chapters
    .flatMap((ch) => ch.roles.flatMap((r) => r.highlights))
    .map((h) => h.text)
    .filter((text) => !source.includes(plainWords(text)));
}
