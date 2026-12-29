// Whether the site shows a term, such as "Kafka" or "code reviews". An answer may say the site doesn't show something
// only when this finds nothing: the model said it of work that is on record (code reviews, TypeScript, the
// deployment pipeline; eval, 2026-12-24), and a quote check can't catch a claim that something is absent.
// It looks for the term and its other names (same-terms.ts), word for word but for word forms. It can't tell that a
// line means the same in words neither uses: that is a missing entry in same-terms.ts.
import { blocks, WANTS } from './blocks.ts';
import { allProjects, allRoles } from './lookups.ts';
import type { Content } from './schema.ts';
import { words } from './search.ts';
import { otherWays } from './same-terms.ts';

/** shown: a line or its tags show it. listed: only the skills list names it. missing: nothing does. */
export type OnRecord = { status: 'shown'; ids: string[] } | { status: 'listed' | 'missing' };

// What he wants or where he is, not work he has done.
const NOT_WORK = new Set<string>([...WANTS, 'location', 'contact', 'summary-motivation']);

/** Every place a term may be: each line's text, and each of its tags on its own, so words of two tags never join up. */
function places(c: Content) {
  const tags = new Map<string, { headings: string[]; skills: string[] }>();
  for (const { role } of allRoles(c)) for (const h of role.highlights) tags.set(h.id, { headings: [], skills: h.skills });
  for (const { project } of allProjects(c)) {
    tags.set(project.context.id, { headings: [project.title], skills: project.skills });
    for (const s of project.sections) for (const p of s.points) tags.set(p.id, { headings: [s.heading, project.title], skills: project.skills });
  }
  return blocks(c)
    .filter((b) => !NOT_WORK.has(b.id) && b.id !== c.profile.outside_work?.id)
    .map((b) => ({ id: b.id, listed: b.kind === 'skills', texts: [b.text, ...(tags.get(b.id)?.headings ?? [])], skills: tags.get(b.id)?.skills ?? [] }));
}

// One name ("Go", "React", "C++") must match its capitals and symbols: stemmed, "Go" would be found in "go through".
const isName = (term: string) => !/\s/.test(term) && /\p{Lu}|[+#]/u.test(term);
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function says(text: string, term: string): boolean {
  if (isName(term)) return new RegExp(`(?<![\\p{L}\\p{N}])${escape(term)}s?(?![\\p{L}\\p{N}+#])`, 'u').test(text);
  // The words together, in any order, with at most one other between them: "design reviews" finds "reviewed the design".
  const want = words(term);
  if (!want.length) return false;
  const have = words(text);
  const span = want.length + (want.length > 1 ? 1 : 0);
  return have.some((_, i) => {
    const near = have.slice(i, i + span);
    return want.every((w) => near.includes(w));
  });
}

// Words that add nothing to a term, and those that add nothing to a name: "code reviews specifically" asks for code
// reviews, "CI/CD systems" for CI/CD, and "React in use" for React.
const AROUND = /^(?:the|his|any|a|an)\s+|\s+(?:specifically|explicitly|directly|itself|as such|by name)$/gi;
const FILLER = /\s+(?:work|experience|systems?|practices?|skills?|usage|in use)$/i;
// One ordinary word ("design", "caching", "safety") is in lines about other things, so only a skill tag that is that
// word shows it. A word on the list of equivalent terms is never ordinary.
const isOrdinary = (term: string) => words(term).length === 1 && !isName(term) && !otherWays(term).length;

export function onRecord(c: Content, asked: string): OnRecord {
  const term = asked.trim().replace(AROUND, '');
  // Only for a name or a listed term: without its last word, "frontend work" would match any line with "frontend".
  const core = term.replace(FILLER, '');
  const ways = [term, ...otherWays(term), ...(isName(core) || otherWays(core).length ? [core, ...otherWays(core)] : [])];
  const tagged = (skills: string[]) => skills.some((s) => words(s).join(' ') === words(term).join(' '));
  const hits = places(c).filter((p) => (isOrdinary(term) && !p.listed ? tagged(p.skills) : ways.some((w) => [...p.texts, ...p.skills].some((t) => says(t, w)))));
  const shown = hits.filter((h) => !h.listed);
  if (shown.length) return { status: 'shown', ids: shown.map((h) => h.id) };
  return { status: hits.length ? 'listed' : 'missing' };
}
