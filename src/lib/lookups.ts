// Lookups over the career content that every consumer shares (pages, MCP server, checks, later the
// chatbot). They take the content as an argument, so tests can pass in a modified copy.
import type { Chapter, Content, Project, Role } from './schema.ts';
import { duration, monthCount, monthOf, monthsCovered, period, spanOf } from './dates.ts';

export const allRoles = (c: Content) => c.timeline.chapters.flatMap((chapter) => chapter.roles.map((role) => ({ chapter, role })));
export const allProjects = (c: Content) => allRoles(c).flatMap(({ role }) => role.projects.map((project) => ({ role, project })));
export const findProject = (c: Content, id: string) => allProjects(c).find(({ project }) => project.id === id);
/** A project's citable text: its context, then each section's points. */
export const projectPoints = (p: Project) => [p.context, ...p.sections.flatMap((s) => s.points)];

/**
 * The employer behind each role, résumé bullet and project point, by id: the company and its section's title
 * ("Amazon payments"). A lead may name the employer of what it quotes.
 */
export function employerOf(c: Content): Map<string, string[]> {
  const m = new Map<string, string[]>();
  for (const { chapter, role } of allRoles(c)) {
    const names = [role.company, chapter.title];
    m.set(role.id, names);
    for (const h of role.highlights) m.set(h.id, names);
    for (const p of role.projects) for (const x of projectPoints(p)) m.set(x.id, names);
  }
  return m;
}

export const roleLabel = (r: Role) => `${r.title}, ${r.company}`;

/** The résumé page's section for a role: its own, or its chapter's when the chapter is dated as a whole (early experience). */
export const resumeAnchor = (ch: Chapter, r?: Role) => (ch.period || !r ? ch.id : r.id);

/** How long a role lasted ("2 years 4 months"), to `now` if it continues. Undefined for a role without its own month dates. */
export function roleDuration(r: Role, now: Date): string | undefined {
  const n = r.period && monthCount(r.period, now);
  return n === undefined ? undefined : duration(n);
}

/**
 * A chapter's dates and time in total (Amazon payments: Jan 2024 – Present, 3 years as of Dec 2026), each month
 * counted once. Undefined for a chapter whose roles have no dates of their own (early experience).
 */
export function chapterDates(ch: Chapter, now: Date) {
  const periods = ch.roles.flatMap((r) => (r.period ? [r.period] : []));
  if (periods.length === 0 || periods.length < ch.roles.length) return undefined;
  return { period: spanOf(periods), duration: duration(monthsCovered(periods, now)) };
}

/** What the full-time total leaves out: a chapter whose roles are all internships, or the internships themselves in a mixed chapter. */
export function internshipsLeftOut(c: Content) {
  return c.timeline.chapters.flatMap((ch) => {
    const out = ch.roles.filter((r) => r.type === 'internship');
    if (out.length === 0) return [];
    return out.length < ch.roles.length ? out.map(roleLabel) : [ch.period ? `${ch.title}, ${period(ch.period)}` : ch.title];
  });
}

/** Full-time experience: the full-time roles, each month counted once. `excludes` names what's left out. */
export function fullTimeExperience(c: Content, now: Date) {
  const periods = allRoles(c).flatMap(({ role }) => (role.type === 'full-time' ? [role.period!] : []));
  const left = internshipsLeftOut(c);
  return {
    total: duration(monthsCovered(periods, now)),
    period: period(spanOf(periods)),
    as_of: monthOf(now),
    counted: 'Calendar months, first and last included. A promotion month belongs to two roles and counts once, so the roles added up can come to a month more.',
    ...(left.length ? { excludes: `Internships: ${left.join('; ')}` } : {}),
  };
}

/**
 * Every duration the tools compute, in one place. The eval's judge reads this alongside the content, so it
 * holds answers to what the MCP actually serves.
 */
export function computedDates(c: Content, now: Date) {
  return {
    as_of: monthOf(now),
    full_time_experience: fullTimeExperience(c, now),
    employers: c.timeline.chapters.flatMap((ch) => {
      const d = chapterDates(ch, now);
      return d ? [{ group: ch.title, period: period(d.period), duration: d.duration }] : [];
    }),
    roles: allRoles(c).flatMap(({ role }) => {
      const d = roleDuration(role, now);
      return d ? [{ role: roleLabel(role), type: role.type, duration: d }] : [];
    }),
  };
}

// All of a project's text in one string, for search.
export const projectText = (p: Project) =>
  [p.title, p.context.text, ...p.sections.flatMap((s) => [s.heading, ...s.points.map((x) => x.text)]), ...p.skills].join(' ');
