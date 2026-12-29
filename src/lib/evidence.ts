// Matches a list of requirements (a job posting's, or any list of asks) to the facts on record, for the
// match_requirements tool. Built to scale past this site's size:
// - What it searches is every citable fact (blocks.ts), so whatever comes back can be quoted and checked.
// - Each fact is indexed by its text and its tags: the skills a bullet or project shows, and a project point's
//   project title and section. Tags carry what the text leaves unsaid: a point that says "AI-first ... Kiro" sits in
//   a project tagged "AI-assisted development".
// - Scored with BM25: a word counts for less the more facts use it, so "Kiro" outweighs "AI".
// - Each requirement is searched in several phrasings, its own words and other ways of saying it that the assistant
//   gives (the meaning, where the words differ), and the rankings are fused (reciprocal rank fusion), so one phrasing
//   that matches is enough. A list of equivalent terms (same-terms.ts) adds the ones it knows, such as "deployment
//   pipeline" for "CI/CD", whether or not the assistant thinks of them.
// - Each requirement gets its few best facts, so the output grows with the number of requirements, not the record.
// A vector index (embeddings) would be one more ranking to fuse in `matchRequirements`, with no change to the tool.
import { citable, WANTS } from './blocks.ts';
import { allProjects, allRoles } from './lookups.ts';
import type { Content } from './schema.ts';
import { otherWaysIn } from './same-terms.ts';
import { words } from './search.ts';

/** Facts returned for each requirement, best first; one that names several things gets more, up to the most. */
export const FACTS_PER_REQUIREMENT = 5;
export const MAX_FACTS_PER_REQUIREMENT = 10;
/** How much a tag counts against a word of the fact's own text. Tuned on the retrieval check (2026-12-21): 0.25 to 1.5 scored within 2 of 24. */
const TAG_WEIGHT = 1;
// BM25's usual constants: how fast repeats of a word stop adding (K1), and how much a long fact is discounted (B).
const K1 = 1.2;
const B = 0.75;
// Reciprocal rank fusion's constant: a fact's share from one phrasing is 1 / (RRF_K + its rank there). Small, so a
// phrasing's top matches count for much more than its tail: 3 beat 10 and 60 on the retrieval check (2026-12-21).
const RRF_K = 3;

export interface Fact {
  id: string;
  text: string;
  /** Where it is on the site, by id: a project (for get_project) and its role, a role's résumé bullets, the skills list, education or profile. */
  where: string;
}

interface Indexed extends Fact {
  tf: Map<string, number>;
  length: number;
}

export interface Index {
  facts: Indexed[];
  /** Every fact's words and tags in order, to tell whether a phrase is on record as it is. */
  phrases: string;
  idf: Map<string, number>;
  avgLength: number;
}

// Where each fact sits, and its tags, from the content: citable() gives the text but not the context.
function context(c: Content) {
  const at = new Map<string, { where: string; tags: string[] }>();
  for (const { role, project } of allProjects(c)) {
    const where = `project ${project.id}, role ${role.id}`;
    at.set(project.context.id, { where, tags: [project.title, ...project.skills] });
    for (const s of project.sections) for (const p of s.points) at.set(p.id, { where, tags: [project.title, s.heading, ...project.skills] });
  }
  for (const { role } of allRoles(c)) for (const h of role.highlights) at.set(h.id, { where: `résumé, role ${role.id}`, tags: h.skills });
  return at;
}

const KIND_WHERE: Record<string, string> = { skills: 'skills list', list: 'profile', fact: 'résumé dates', claim: 'profile' };

/** The index over every citable fact. Built once per content and date (durations in the role facts count to `now`). */
export function buildIndex(c: Content, now: Date): Index {
  const at = context(c);
  const skip = new Set<string | undefined>([c.profile.outside_work?.id, 'contact', ...WANTS]);
  const facts = citable(c, now)
    .filter((b) => !skip.has(b.id))
    .map((b): Indexed => {
      const ctx = at.get(b.id);
      const where = ctx?.where ?? (b.id.startsWith('education-') ? 'education' : (KIND_WHERE[b.kind] ?? 'profile'));
      const tf = new Map<string, number>();
      const add = (w: string, n: number) => tf.set(w, (tf.get(w) ?? 0) + n);
      const text = words(b.text);
      const tags = (ctx?.tags ?? []).flatMap(words);
      for (const w of text) add(w, 1);
      for (const w of tags) add(w, TAG_WEIGHT);
      return { id: b.id, text: b.text, where, tf, length: text.length + TAG_WEIGHT * tags.length };
    });
  const df = new Map<string, number>();
  for (const f of facts) for (const w of f.tf.keys()) df.set(w, (df.get(w) ?? 0) + 1);
  const n = facts.length;
  const idf = new Map([...df].map(([w, d]) => [w, Math.log(1 + (n - d + 0.5) / (d + 0.5))]));
  // A mark between texts, so the last word of one and the first of the next never read as a phrase.
  const phrases = facts.flatMap((f) => [f.text, ...(at.get(f.id)?.tags ?? [])]).map((t) => ` ${words(t).join(' ')} `).join('|');
  return { facts, phrases, idf, avgLength: facts.reduce((s, f) => s + f.length, 0) / n };
}

/** Facts matching one phrasing, best first, with their BM25 scores; none for a phrasing whose words no fact uses. */
export function bm25(index: Index, phrasing: string): { fact: Indexed; score: number }[] {
  const terms = [...new Set(words(phrasing).filter((t) => t.length > 1))];
  return index.facts
    .map((fact) => {
      let score = 0;
      for (const t of terms) {
        const tf = fact.tf.get(t);
        if (!tf) continue;
        score += (index.idf.get(t) ?? 0) * ((tf * (K1 + 1)) / (tf + K1 * (1 - B + (B * fact.length) / index.avgLength)));
      }
      return { fact, score };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score);
}

export interface Requirement {
  ask: string;
  also?: string[];
}

/**
 * The parts of a requirement that names several things ("cloud infrastructure, data platforms, APIs"), each searched
 * on its own: searched whole, the parts with the most matches crowd the others out of its few facts (eval,
 * 2026-12-22: data platforms lost to cloud and monitoring). One that names a single thing has no parts.
 */
export function partsOf(ask: string): string[] {
  const parts = ask
    .replace(/[()]/g, ',')
    .split(/[,;/]|\band\b|\bor\b/i)
    .map((p) => p.trim())
    .filter((p) => words(p).some((w) => w.length > 1));
  return parts.length > 1 ? parts.slice(0, MAX_FACTS_PER_REQUIREMENT) : [];
}

/**
 * Each requirement's best facts, best first: its phrasings (its own words, each of its parts, and its other ways of
 * saying it) searched separately and their rankings fused, with room for each phrasing's best match.
 */
export function matchRequirements(index: Index, requirements: Requirement[], perRequirement = FACTS_PER_REQUIREMENT) {
  return requirements.map(({ ask, also = [] }) => {
    const parts = partsOf(ask);
    // Only for a term the record doesn't use, and only the equivalents it does: the rest would find nothing.
    const onRecord = (name: string) => index.phrases.includes(` ${name} `);
    const same = [...new Set([ask, ...also].flatMap((p) => otherWaysIn(p, onRecord)))].filter((w) => words(w).every((x) => index.idf.has(x)));
    const phrasings = [ask, ...parts, ...also, ...same];
    // Room for every phrasing's best match, so a part or rewording that finds something different is never cut.
    const room = Math.min(MAX_FACTS_PER_REQUIREMENT, Math.max(perRequirement, phrasings.length));
    // Each fact's best rank under any phrasing, then its fused score: every phrasing's top match comes before any
    // phrasing's second, so one part's matches can't crowd out another's, and agreement breaks ties.
    const fused = new Map<string, { fact: Indexed; best: number; score: number }>();
    for (const phrasing of phrasings) {
      bm25(index, phrasing).forEach(({ fact }, rank) => {
        const prev = fused.get(fact.id);
        fused.set(fact.id, { fact, best: Math.min(prev?.best ?? rank, rank), score: (prev?.score ?? 0) + 1 / (RRF_K + rank + 1) });
      });
    }
    const best = [...fused.values()].sort((a, b) => a.best - b.best || b.score - a.score).slice(0, room);
    return { ask, facts: best.map(({ fact }) => ({ id: fact.id, text: fact.text, where: fact.where })) };
  });
}
