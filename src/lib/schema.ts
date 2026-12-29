import { z } from 'zod';

// Where a fact comes from. Every claim on the site, in the MCP and (later) in the chatbot
// must name one of these.
export const Source = z.enum([
  'resume', // Razeen's résumé (Sep 2026 version)
  'linkedin', // LinkedIn profile export
  'razeen', // written or approved by Razeen directly
]);

// An id is an address for citing and linking a piece of content, not a description of it. Once public it
// appears in links, so it never changes, even when the text does (Razeen approved the first 44, 2026-12-07).
export const Id = z.string().regex(/^[a-z0-9-]+$/);

export const Claim = z.object({
  id: Id,
  text: z.string().min(1),
  source: Source,
});

// A résumé bullet. `skills` names the listed skills it shows in use (each must be on the skills list),
// so the MCP can say where each skill is used. Not shown on the pages. `pdf: false` keeps it on the site and out of the
// one-page PDFs.
export const Highlight = Claim.extend({ skills: z.array(z.string()).default([]), pdf: z.boolean().optional() });

const YearMonth = z.string().regex(/^\d{4}(-(0[1-9]|1[0-2]))?$/, 'use YYYY-MM or YYYY');

export const Project = z.object({
  id: Id,
  title: z.string(),
  // Optional, and left out of new entries: a project shows its role's dates (Razeen, 2026-12-14).
  period: z.object({ start: YearMonth, end: YearMonth.optional() }).optional(),
  // Projects on the same system share a `system` id, so the timeline can show the thread.
  system: z.string().optional(),
  // The id of the résumé bullet for this project, in the same role. Its points link there until a write-up exists.
  resume_line: Id.optional(),
  context: Claim,
  sections: z.array(z.object({ heading: z.string(), points: z.array(Claim).min(1) })).min(1),
  skills: z.array(z.string()).default([]),
  case_study: z.string().optional(), // slug of a post, once one exists
});

export const Role = z.object({
  id: Id,
  company: z.string(),
  title: z.string(),
  // Full-time roles make up the full-time total, so each needs its own month dates (checks.ts).
  // "personal" is his own project, such as this site: under Projects on the résumé, not a job.
  type: z.enum(['full-time', 'internship', 'personal']),
  // Optional: roles in a chapter that has its own period (early experience) show no dates.
  period: z.object({ start: YearMonth, end: YearMonth.optional() }).optional(),
  highlights: z.array(Highlight).default([]),
  projects: z.array(Project).default([]),
});

export const Chapter = z.object({
  id: Id,
  title: z.string(),
  period: z.object({ start: YearMonth, end: YearMonth.optional() }).optional(),
  // One line in Razeen's own words. Left empty until he writes it; never generated.
  summary: z.string().optional(),
  roles: z.array(Role).min(1),
});

export const Timeline = z.object({ chapters: z.array(Chapter).min(1) });

export const Profile = z.object({
  name: z.string(),
  headline: z.string(),
  /** The site's description in search results, which cut off near 155 characters. */
  search_description: z.string().max(155),
  summary: z.array(Claim),
  /** The homepage's short location line; open_to is the full one, used everywhere else. */
  based_in: z.string(),
  open_to: z.string(),
  looking_for: Claim,
  outside_work: Claim.optional(),
  contact: z.object({ email: z.email(), linkedin: z.url().optional() }),
  education: z.array(z.object({ id: Id, school: z.string(), degree: z.string(), honors: z.string().optional() })),
  skills: z.object({ source: Source, groups: z.record(z.string(), z.array(z.string())) }),
});

// A line used only in a PDF résumé made for one kind of role (content/resumes.yaml). Not shown on the pages or in the MCP.
export const ResumeLine = Claim.extend({
  role: Id, // the job it belongs under
  from: z.array(Id).min(1), // the facts on the site it rests on
  retells: z.array(Id).default([]), // lines telling the same story: a version uses only one of them
});

export const ResumeVersion = z.object({
  id: Id,
  file: z.string().regex(/^[a-z]$/, 'use one letter'), // its address: /resumes/<file>.pdf, which doesn't name the version
  name: z.string(),
  about: z.string(), // the roles it's for, as Claude reads it when it matches a posting
  roles: z.record(Id, z.array(Id).min(1)), // each full-time job's lines, best first
  earlier: z.array(Id),
  skills: z.array(z.string()), // the template's skill lines, in order (shorter than the site's groups)
});

export const Resumes = z.object({ lines: z.array(ResumeLine), versions: z.array(ResumeVersion).min(1) });

export const Content = z.object({ profile: Profile, timeline: Timeline, resumes: Resumes });
export type Content = z.infer<typeof Content>;
export type Project = z.infer<typeof Project>;
export type Role = z.infer<typeof Role>;
export type Chapter = z.infer<typeof Chapter>;
export type Claim = z.infer<typeof Claim>;
export type ResumeVersion = z.infer<typeof ResumeVersion>;
