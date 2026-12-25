// Search over the career content. Shared by the MCP's find_experience tool and, in v2, the
// chatbot (to pull facts for the LLM to cite).
import type { Content } from './schema.ts';
import { stemmer } from 'stemmer';
import { period } from './dates.ts';
import { allProjects, allRoles, projectText, roleDuration, roleLabel } from './lookups.ts';
import { skillsWithEvidence } from './skills.ts';
import { undatedNote } from './tools.ts';

export interface Ranked<T> {
  item: T;
  score: number; // higher is better; only items above 0 are returned
  partial: boolean; // true when the item matched some of the query, not all of it
}

// Points a project found by a search carries (Razeen, 2026-12-21): enough to show why it matched, few enough that a
// broad search such as "AI" doesn't return most of the write-ups.
const POINTS_PER_PROJECT = 3;

// Words that carry no meaning in a search ("0 to 1" should not match every fact containing "to").
const FILLER_WORDS = new Set(['to', 'the', 'of', 'and', 'a', 'in', 'for', 'with']);

// Lowercase words, minus filler, reduced to their stems with the Porter stemmer, so "testing",
// "tests" and "tested" all become "test". Query and text go through the same steps, so they can be
// compared for equality: "aws" (stem "aw") never matches "award".
export const words = (s: string) =>
  s
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w && !FILLER_WORDS.has(w))
    .map(stemmer);

// Ranks items for a query, best first, and drops the ones that don't match at all. Written by
// Razeen; spec in test/search.test.ts.
// Score: one point per query word found in the item, plus a bonus when the whole query appears
// as a phrase, so exact phrases come first. The bonus only breaks ties between full matches.
export function rank<T>(query: string, items: T[], text: (item: T) => string): Ranked<T>[] {
  const terms = words(query).filter((t) => t.length > 1);
  return items
    .map((item) => {
      const s = words(text(item));
      const hits = terms.filter((t) => s.includes(t)).length;
      const phrase = (' ' + s.join(' ') + ' ').includes(' ' + terms.join(' ') + ' ');
      const bonus = hits === terms.length && phrase ? terms.length : 0;
      return { item, score: hits + bonus, partial: hits < terms.length };
    })
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score);
}

// Highlights, projects and skills that match a query, each list ranked. A highlight carries its
// role's dates and how long the role lasted, counted to `now` if it continues; a skill carries where
// it's used (src/lib/skills.ts).
export function searchExperience(c: Content, query: string, now = new Date()) {
  const highlights = allRoles(c).flatMap(({ chapter, role }) => {
    const dates = !role.period && chapter.period ? { dates: undatedNote(chapter.title, period(chapter.period)) } : {};
    return role.highlights.map((h) => ({ role: roleLabel(role), role_id: role.id, role_type: role.type, period: role.period, duration: roleDuration(role, now), ...dates, ...h }));
  });
  // A project carries the points that matched, best first, so a search turns up the evidence itself and not only the
  // write-up to open (Razeen, 2026-12-21). Ranked on each point's own text; a project that matches only on its title
  // comes back with none.
  const projects = allProjects(c).map(({ role, project }) => {
    const points = rank(query, [project.context, ...project.sections.flatMap((s) => s.points)], (x) => x.text)
      .slice(0, POINTS_PER_PROJECT)
      .map(({ item }) => ({ id: item.id, text: item.text }));
    return { id: project.id, title: project.title, role: roleLabel(role), points, project };
  });
  const skills = skillsWithEvidence(c);

  const flat = <T>(r: Ranked<T>[]) => r.map(({ item, partial }) => ({ ...item, ...(partial ? { partial } : {}) }));
  return {
    highlights: flat(rank(query, highlights, (h) => h.text)),
    projects: flat(rank(query, projects, (p) => projectText(p.project))).map(({ project: _p, ...rest }) => rest),
    skills: flat(rank(query, skills, (s) => [s.skill, s.part_of].filter(Boolean).join(' '))),
  };
}
