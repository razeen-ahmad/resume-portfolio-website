// Each skill on the résumé's list, and where the site shows it in use. Bullets and projects name the
// skills they used (`skills` in content/timeline.yaml); this turns that around, so a reader can tell a
// skill that is only listed from one a bullet or project shows. Shared by the MCP, the content
// checks and, later, the chatbot.
import { SITE_URL } from './config.ts';
import { allProjects, allRoles, resumeAnchor, roleLabel } from './lookups.ts';
import type { Content } from './schema.ts';

export interface ListedSkill {
  skill: string;
  group: string;
  part_of?: string; // "ECS" is listed inside "AWS (Lambda, ECS, …)"
  names: string[]; // what a tag may call it
}

export type Evidence =
  | { kind: 'highlight'; role: string; text: string; url: string }
  | { kind: 'project'; role: string; id: string; title: string };

/** Said wherever skills are served, so no reader takes an empty list as "never used it". */
export const SKILLS_NOTE =
  'Skills listed on his résumé. used_in names the résumé bullets and projects on this site that show a skill in use. ' +
  "An empty used_in means nothing on this site shows it yet, not that he hasn't used it.";

/**
 * The listed skills, one entry each. "AWS (Lambda, ECS, S3)" lists three skills under AWS; one name in
 * brackets ("Relational (SQL)") or a slash ("Elasticsearch/OpenSearch") is another name for the same skill.
 */
export function listedSkills(c: Content): ListedSkill[] {
  return Object.entries(c.profile.skills.groups).flatMap(([group, list]) =>
    list.flatMap((entry) => {
      const m = entry.match(/^(.*?)\s*\((.*)\)$/);
      const inside = m ? m[2].split(',').map((s) => s.trim()) : [];
      if (m && inside.length > 1) return inside.map((part) => ({ skill: part, group, part_of: m[1], names: [part] }));
      const names = [...new Set([entry, ...(m ? [m[1], ...inside] : []), ...entry.split('/')])];
      return [{ skill: entry, group, names }];
    }),
  );
}

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** The listed skill a tag names, if any. */
export const findSkill = (skills: ListedSkill[], tag: string) => skills.find((s) => s.names.some((n) => same(n, tag)));

/** Each listed skill with the bullets and projects that show it. A project's tags may also name topics off the list. */
export function skillsWithEvidence(c: Content) {
  const skills = listedSkills(c);
  const used = new Map(skills.map((s) => [s, [] as Evidence[]]));
  const add = (tag: string, e: Evidence) => {
    const s = findSkill(skills, tag);
    if (s && !used.get(s)!.some((x) => JSON.stringify(x) === JSON.stringify(e))) used.get(s)!.push(e);
  };
  for (const { chapter, role } of allRoles(c)) {
    for (const h of role.highlights) {
      const e: Evidence = { kind: 'highlight', role: roleLabel(role), text: h.text, url: `${SITE_URL}/resume#${resumeAnchor(chapter, role)}` };
      for (const tag of h.skills) add(tag, e);
    }
  }
  for (const { role, project } of allProjects(c)) {
    for (const tag of project.skills) add(tag, { kind: 'project', role: roleLabel(role), id: project.id, title: project.title });
  }
  return skills.map((s) => {
    const { names: _names, ...rest } = s;
    return { ...rest, source: c.profile.skills.source, used_in: used.get(s)! };
  });
}

/** The skills as the MCP serves them: grouped as on the résumé, each with where it's used. */
export function skillsView(c: Content) {
  const groups: Record<string, Omit<ReturnType<typeof skillsWithEvidence>[number], 'group' | 'source'>[]> = {};
  for (const { group, source: _s, ...s } of skillsWithEvidence(c)) (groups[group] ??= []).push(s);
  return { source: c.profile.skills.source, note: SKILLS_NOTE, groups };
}
