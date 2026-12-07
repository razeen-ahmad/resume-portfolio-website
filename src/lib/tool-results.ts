// What each MCP tool returns, as plain data. The MCP server (src/worker/mcp.ts) and the chatbot
// (src/lib/assistant.ts) both run tools through here, so a recruiter's AI and the site's own chat
// see the same facts in the same shape. Tool names and descriptions live in tools.ts.
import { z } from 'zod';
import { SITE_URL } from './config.ts';
import { monthOf } from './dates.ts';
import { allProjects, chapterDates, findProject, fullTimeExperience, roleDuration, roleLabel } from './lookups.ts';
import type { Content, Role } from './schema.ts';
import { searchExperience } from './search.ts';
import { SKILLS_NOTE, skillsView } from './skills.ts';
import type { ToolName } from './tools.ts';

/** Each tool's inputs, as Zod shapes (the form the MCP SDK takes). Tools not listed take none. */
export const TOOL_INPUTS = {
  get_project: { id: z.string().describe('Project id, e.g. "stress-testing"') },
  find_experience: { query: z.string().min(2).describe('Technology, skill or kind of work') },
} satisfies Partial<Record<ToolName, z.ZodRawShape>>;

/** A tool's inputs as one Zod object, for checking what an assistant sends. */
export const toolInputSchema = (name: ToolName) => z.object((TOOL_INPUTS as Partial<Record<ToolName, z.ZodRawShape>>)[name] ?? {});

export type ToolResult = { data: unknown } | { error: string };

const roleSummary = (r: Role, now: Date) => ({
  id: r.id,
  company: r.company,
  title: r.title,
  type: r.type,
  period: r.period,
  duration: roleDuration(r, now),
  highlights: r.highlights,
  projects: r.projects.map((p) => ({ id: p.id, title: p.title })),
});

/**
 * Runs one tool. `input` must already match the tool's TOOL_INPUTS shape. `now` is the moment of the
 * request: durations of current roles count up to its month.
 */
export function toolResult(c: Content, name: ToolName, input: Record<string, unknown>, now: Date): ToolResult {
  switch (name) {
    case 'get_profile': {
      const { outside_work: _omit, ...profile } = c.profile;
      return { data: { ...profile, skills: skillsView(c), full_time_experience: fullTimeExperience(c, now) } };
    }
    case 'get_project': {
      const id = String(input.id);
      const hit = findProject(c, id);
      if (!hit) return { error: `No project "${id}". Known ids: ${allProjects(c).map((x) => x.project.id).join(', ')}` };
      return { data: { role: roleLabel(hit.role), ...hit.project } };
    }
    case 'find_experience': {
      const query = String(input.query);
      return { data: { query, durations_as_of: monthOf(now), skills_note: SKILLS_NOTE, ...searchExperience(c, query, now) } };
    }
    case 'get_resume':
      return {
        data: {
          url: `${SITE_URL}/resume`,
          name: c.profile.name,
          full_time_experience: fullTimeExperience(c, now),
          durations_as_of: monthOf(now),
          experience: c.timeline.chapters.map((ch) => {
            const dates = chapterDates(ch, now);
            return {
              group: ch.title,
              period: ch.period ?? dates?.period,
              duration: dates?.duration,
              ...(ch.summary ? { summary: ch.summary } : {}),
              roles: ch.roles.map((r) => roleSummary(r, now)),
            };
          }),
          education: c.profile.education,
          skills: skillsView(c),
        },
      };
    case 'get_contact':
      return { data: { ...c.profile.contact, looking_for: c.profile.looking_for, open_to: c.profile.open_to } };
  }
}

/** A tool result as the text an assistant reads: the MCP's exact format. */
export const toolText = (r: ToolResult) => ('data' in r ? JSON.stringify(r.data, null, 2) : r.error);
