// Search over the career content. Shared by the MCP's find_experience tool and, in v2, the
// chatbot (to pull facts for the LLM to cite).
import type { Content } from './schema.ts';
import { allProjects, allRoles, projectText, roleLabel } from './content.ts';

export interface Ranked<T> {
  item: T;
  score: number; // higher is better; only items above 0 are returned
  partial: boolean; // true when the item matched some of the query, not all of it
}

// Ranks items for a query, best first, and drops the ones that don't match at all.
//
// By hand (Razeen): replace this body. The spec is in test/search.test.ts (skipped until then).
// Until then this keeps v1's behaviour: any query word, as a substring, anywhere in the text.
export function rank<T>(query: string, items: T[], text: (item: T) => string): Ranked<T>[] {
  const terms = query.toLowerCase().split(/\s+/).filter((t) => t.length > 1);
  return items
    .map((item) => {
      const s = text(item).toLowerCase();
      const hits = terms.filter((t) => s.includes(t)).length;
      return { item, score: hits, partial: hits < terms.length };
    })
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score);
}

// Highlights, projects and skills that match a query, each list ranked.
export function searchExperience(c: Content, query: string) {
  const highlights = allRoles(c).flatMap(({ role }) =>
    role.highlights.map((h) => ({ role: roleLabel(role), period: role.period, ...h })),
  );
  const projects = allProjects(c).map(({ role, project }) => ({ id: project.id, title: project.title, role: roleLabel(role), project }));
  const skills = Object.entries(c.profile.skills).flatMap(([group, list]) => list.map((skill) => ({ group, skill, source: 'resume' })));

  const flat = <T>(r: Ranked<T>[]) => r.map(({ item, partial }) => ({ ...item, ...(partial ? { partial } : {}) }));
  return {
    highlights: flat(rank(query, highlights, (h) => h.text)),
    projects: flat(rank(query, projects, (p) => projectText(p.project))).map(({ project: _p, ...rest }) => rest),
    skills: flat(rank(query, skills, (s) => s.skill)),
  };
}
