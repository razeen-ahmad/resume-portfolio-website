// The career content, built from content/*.yaml by `npm run content`, and the lookups every
// consumer shares (pages, MCP server, later the chatbot). Lookups take the content as an argument,
// so tests can pass in a modified copy.
import raw from '../../generated/content.json';
import type { Content, Project, Role } from './schema.ts';

export const content = raw as Content;

export const allRoles = (c: Content) => c.timeline.chapters.flatMap((chapter) => chapter.roles.map((role) => ({ chapter, role })));
export const allProjects = (c: Content) => allRoles(c).flatMap(({ role }) => role.projects.map((project) => ({ role, project })));
export const findProject = (c: Content, id: string) => allProjects(c).find(({ project }) => project.id === id);

export const roleLabel = (r: Role) => `${r.title}, ${r.company}`;

// All of a project's text in one string, for search.
export const projectText = (p: Project) =>
  [p.title, p.context.text, ...p.sections.flatMap((s) => [s.heading, ...s.points.map((x) => x.text)]), ...p.skills].join(' ');
