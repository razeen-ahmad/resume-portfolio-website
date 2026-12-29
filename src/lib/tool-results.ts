// What each MCP tool returns, as plain data. The MCP server (src/worker/mcp.ts) and the chatbot
// (src/lib/assistant.ts) both run tools through here, so a recruiter's AI and the site's own chat
// see the same facts in the same shape. Tool names and descriptions live in tools.ts.
import { z } from 'zod';
import { FIELD_IDS, FULL_TIME_ID } from './blocks.ts';
import { SITE_URL } from './config.ts';
import { monthOf, period } from './dates.ts';
import { allProjects, chapterDates, findProject, fullTimeExperience, roleDuration, roleLabel } from './lookups.ts';
import type { Content, Role } from './schema.ts';
import { buildIndex, matchRequirements } from './evidence.ts';
import { searchExperience } from './search.ts';
import { SKILLS_NOTE, skillsView } from './skills.ts';
import { MATCH_NOTE, NO_MATCH_NOTE, undatedNote, type ToolName } from './tools.ts';

/** Each tool's inputs, as Zod shapes (the form the MCP SDK takes). Tools not listed take none. */
export const TOOL_INPUTS = {
  get_project: { id: z.string().describe('Project id, e.g. "stress-testing"') },
  find_experience: { query: z.string().min(2).describe('Technology, skill or kind of work') },
  match_requirements: {
    requirements: z
      .array(
        z.object({
          ask: z.string().min(2).max(300).describe("The requirement, in the posting's words"),
          // Required: left optional, 3 of 8 test runs skipped it for some or all items, and search then matches only
          // the posting's own words (2026-12-22).
          also: z.array(z.string().min(2).max(100)).max(6).describe('Other short ways his record might say it'),
        }),
      )
      .min(1)
      .max(40)
      .describe('Every requirement, one each'),
  },
} satisfies Partial<Record<ToolName, z.ZodRawShape>>;

/** A tool's inputs as one Zod object, for checking what an assistant sends. */
export const toolInputSchema = (name: ToolName) => z.object((TOOL_INPUTS as Partial<Record<ToolName, z.ZodRawShape>>)[name] ?? {});

export type ToolResult = { data: unknown } | { error: string };

// The profile's single fields, each with the id an answer cites it by (blocks.ts). Claims carry theirs already.
const fullTime = (c: Content, now: Date) => ({ id: FULL_TIME_ID, ...fullTimeExperience(c, now) });

// Left out: based_in and search_description, short forms of open_to and the headline for the pages.
const withIds = ({ based_in: _, search_description: __, ...p }: Content['profile']) => ({
  ...p,
  headline: { id: FIELD_IDS.headline, text: p.headline },
  open_to: { id: FIELD_IDS.open_to, text: p.open_to },
  contact: { id: FIELD_IDS.contact, ...p.contact },
});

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
      const { outside_work: _omit, ...profile } = withIds(c.profile);
      return { data: { ...profile, skills: skillsView(c), full_time_experience: fullTime(c, now) } };
    }
    case 'get_project': {
      const id = String(input.id);
      const hit = findProject(c, id);
      if (!hit) return { error: `No project "${id}". Known ids: ${allProjects(c).map((x) => x.project.id).join(', ')}` };
      // The résumé line it expands comes with it, text and all (Razeen, 2026-12-21): the line holds the headline result
      // ($100M, $2M) and the write-up the how, and answers that read only the write-up dropped the result.
      const { resume_line, ...project } = hit.project;
      const line = hit.role.highlights.find((h) => h.id === resume_line);
      return { data: { role: roleLabel(hit.role), role_id: hit.role.id, ...(line ? { resume_line: { id: line.id, text: line.text } } : {}), ...project } };
    }
    case 'find_experience': {
      const query = String(input.query);
      const found = searchExperience(c, query, now);
      const none = !found.highlights.length && !found.projects.length && !found.skills.length;
      return { data: { query, durations_as_of: monthOf(now), skills_note: SKILLS_NOTE, ...found, ...(none ? { next: NO_MATCH_NOTE } : {}) } };
    }
    case 'match_requirements': {
      // Each fact's text once, however many requirements it matches; each requirement lists its facts' ids.
      const matched = matchRequirements(buildIndex(c, now), input.requirements as { ask: string; also?: string[] }[]);
      const facts: Record<string, { text: string; where: string }> = {};
      for (const r of matched) for (const f of r.facts) facts[f.id] ??= { text: f.text, where: f.where };
      return { data: { note: MATCH_NOTE, durations_as_of: monthOf(now), requirements: matched.map((r) => ({ ask: r.ask, facts: r.facts.map((f) => f.id) })), facts } };
    }
    case 'get_resume':
      return {
        data: {
          url: `${SITE_URL}/resume`,
          name: c.profile.name,
          full_time_experience: fullTime(c, now),
          durations_as_of: monthOf(now),
          experience: c.timeline.chapters.map((ch) => {
            const dates = chapterDates(ch, now);
            return {
              id: ch.id,
              group: ch.title,
              period: ch.period ?? dates?.period,
              duration: dates?.duration,
              ...(ch.summary ? { summary: ch.summary } : {}),
              roles: ch.roles.map((r) => ({ ...roleSummary(r, now), ...(!r.period && ch.period ? { dates: undatedNote(ch.title, period(ch.period)) } : {}) })),
            };
          }),
          education: c.profile.education,
          skills: skillsView(c),
        },
      };
    case 'get_contact':
      const p = withIds(c.profile);
      return { data: { ...p.contact, looking_for: p.looking_for, open_to: p.open_to } };
  }
}

/** A tool result as the text an assistant reads: the MCP's exact format. */
export const toolText = (r: ToolResult) => ('data' in r ? JSON.stringify(r.data, null, 2) : r.error);
