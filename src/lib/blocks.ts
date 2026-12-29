// Every piece of content an answer can cite: each résumé bullet, project point, paragraph and profile entry,
// with its id and the place on the site that shows it. Most ids are written in content/*.yaml; the profile's
// single fields and the skill groups get theirs here, from their names. Shared by the pages (anchors), the
// tool output, the content checks and the chat's citation checks.
import { SITE_URL } from './config.ts';
import { period } from './dates.ts';
import { allRoles, chapterDates, fullTimeExperience, internshipsLeftOut, projectPoints, resumeAnchor, roleDuration, roleLabel } from './lookups.ts';
import type { Chapter, Content, Role } from './schema.ts';

export interface Block {
  id: string;
  text: string;
  /** Where the site shows it. Absent for text no page shows yet (the profile summary, the full-time total). */
  url?: string;
  /**
   * The heading it sits under there, shown beside a quote of it so a line lifted out keeps that context: an
   * internship's bullet says it is early experience (Razeen, 2026-12-10), and a line from a project's write-up names
   * the project, so "It calls tools through MCP" says what "it" is (Razeen, 2026-12-24). Absent where no heading is above it.
   */
  section?: string;
  /**
   * claim: his words. list: short entries (contact details, education), so one entry is a whole quote.
   * skills: a line of the skills list, also short entries; it shows he lists a skill, not that he used it.
   * fact: dates and durations, written by code from the content (dates.ts), counted to the day of the question.
   */
  kind: 'claim' | 'list' | 'skills' | 'fact';
}

/** Ids for the profile's single fields, which have no place in the YAML to write one. */
export const FIELD_IDS = { headline: 'headline', open_to: 'location', contact: 'contact' } as const;

/**
 * Lines that say what he wants, so they're never evidence of what he has done. The headline says both; the work in it
 * is in summary-amazon too.
 */
export const WANTS = [FIELD_IDS.headline, 'looking-for'] as const;

/** Between the entries of a list block that holds several (the contact line). */
export const LIST_SEPARATOR = ' · ';

/** Id of the computed full-time total. */
export const FULL_TIME_ID = 'full-time-experience';

/** "Cloud/DevOps" -> "skills-cloud-devops". Renaming a group changes its id. */
export const skillGroupId = (group: string) =>
  `skills-${group.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}`;

export const educationText = (e: Content['profile']['education'][number]) =>
  [e.school, e.degree, e.honors].filter(Boolean).join(', ');

const home = (id: string) => `${SITE_URL}/#${id}`;

/** A role's heading on the résumé page: the role, and for early experience the block it sits in. */
const roleSection = (ch: Chapter, r: Role) => (ch.period ? `${roleLabel(r)}, ${ch.title} (${period(ch.period)})` : roleLabel(r));
const resume = (id: string) => `${SITE_URL}/resume/#${id}`;

/** The written content: the 44 blocks Razeen approved ids for (2026-12-07). */
export function blocks(c: Content): Block[] {
  const p = c.profile;
  const claim = (id: string, text: string, url?: string, section?: string): Block => ({ id, text, url, kind: 'claim', ...(section ? { section } : {}) });
  const out: Block[] = [
    claim(FIELD_IDS.headline, p.headline, home(FIELD_IDS.headline)),
    ...p.summary.map((s) => claim(s.id, s.text)),
    claim(FIELD_IDS.open_to, p.open_to, resume(FIELD_IDS.open_to)),
    claim(p.looking_for.id, p.looking_for.text, home(p.looking_for.id)),
    ...(p.outside_work ? [claim(p.outside_work.id, p.outside_work.text, home(p.outside_work.id), 'Outside work')] : []),
    {
      id: FIELD_IDS.contact,
      text: [p.contact.email, p.contact.linkedin].filter(Boolean).join(LIST_SEPARATOR),
      url: `${SITE_URL}/contact/`,
      section: 'Contact',
      kind: 'list',
    },
    ...p.education.map((e): Block => ({ id: e.id, text: educationText(e), url: resume(e.id), section: 'Education', kind: 'list' })),
    ...Object.entries(p.skills.groups).map(([g, list]): Block => ({
      id: skillGroupId(g),
      text: `${g}: ${list.join(', ')}`,
      url: resume(skillGroupId(g)),
      section: 'Skills',
      kind: 'skills',
    })),
    ...allRoles(c).flatMap(({ chapter, role }) => role.highlights.map((h) => claim(h.id, h.text, resume(h.id), roleSection(chapter, role)))),
  ];
  for (const { chapter, role } of allRoles(c)) {
    for (const project of role.projects) {
      const url = project.resume_line ? resume(project.resume_line) : undefined;
      for (const x of projectPoints(project)) out.push(claim(x.id, x.text, url, `${project.title}; ${roleSection(chapter, role)}`));
    }
  }
  return out;
}

/**
 * Dates and durations, as of `now`: each employer chapter, each role, and the full-time total. Their ids are
 * the chapter and role ids already in the content.
 */
export function factBlocks(c: Content, now: Date): Block[] {
  const fact = (id: string, parts: (string | undefined)[], url?: string): Block => ({ id, text: parts.filter(Boolean).join(', '), url, kind: 'fact' });
  const out: Block[] = [];
  for (const ch of c.timeline.chapters) {
    const d = chapterDates(ch, now);
    const when = ch.period ? period(ch.period) : d && period(d.period);
    out.push(fact(ch.id, [ch.title, when, d?.duration], resume(resumeAnchor(ch, ch.roles[0]))));
    for (const r of ch.roles) {
      // A role with no dates of its own sits inside its block's range rather than spanning it (Razeen, 2026-12-09:
      // "2020 – 2022" on each early role read as each lasting that long).
      const dates = r.period ? period(r.period) : when && `${ch.title} (${when})`;
      out.push(fact(r.id, [roleLabel(r), r.type, dates, roleDuration(r, now)], resume(resumeAnchor(ch, r))));
    }
  }
  const ft = fullTimeExperience(c, now);
  // It names what it leaves out, in the words the tools give, so a quote of them is on the site (Razeen, 2026-12-09).
  const left = internshipsLeftOut(c);
  const notCounted = left.length ? `not counting internships (${left.join('; ')})` : undefined;
  out.push(fact(FULL_TIME_ID, [`${ft.total} of full-time experience`, ft.period, `as of ${ft.as_of}`, notCounted]));
  return out;
}

/** Everything an answer may cite, as of `now`. */
export const citable = (c: Content, now: Date) => [...blocks(c), ...factBlocks(c, now)];

/** Citable blocks by id, for checking what an answer cites. */
export const blockIndex = (c: Content, now: Date) => new Map(citable(c, now).map((b) => [b.id, b]));
