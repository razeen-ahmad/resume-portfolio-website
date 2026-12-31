// An answer a visitor can check. For each thing the question asks about, the model says what it found and
// quotes the site; code checks every quote against the block it cites, drops what fails, and searches the site
// for anything left without evidence. The visitor sees quotes from the site, a few words naming each thing asked
// about, the model's note on each closest match (labeled as such), and on an "answer" layout one short lead
// sentence that code checks too (Razeen, 2026-12-08: option C).
import { citable, LIST_SEPARATOR, WANTS, type Block } from './blocks.ts';
import { askAbout, FOLLOW_UPS, GROUP_NAMES, inWords, NOT_CHECKED_HEADING, notChecked, notOnSite, OFF_TOPIC_REPLY, ROLE_QUESTION, SKILL_ONLY_NOTE } from './chat-config.ts';
import { employerOf } from './lookups.ts';
import { skillsOfLine } from './skills.ts';
import { ungroundedFigures } from './numbers.ts';
import { onRecord } from './on-record.ts';
import { plainText } from './plain-text.ts';
import { otherWays } from './same-terms.ts';
import type { Content } from './schema.ts';

export const MATCHES = ['direct', 'closest', 'none'] as const;

/**
 * How an answer is laid out (Razeen, 2026-12-08). "fit": a pasted job posting, or a role's requirements, in three
 * groups. "answer": everything else, straight: a lead sentence, then his lines, each linked.
 */
export const LAYOUTS = ['fit', 'answer'] as const;
// How much a posting weighs an item. In the fit layout code puts required items first, in the model's order within
// each: told to order them, answers still led with preferred AI items (eval, 2026-12-22: one posting, 10 of 12).
export const PRIORITIES = ['required', 'preferred'] as const;
export type Layout = (typeof LAYOUTS)[number];

interface ModelItem {
  ask: string;
  match: (typeof MATCHES)[number];
  priority?: (typeof PRIORITIES)[number];
  note: string;
  evidence: { id: string; quote: string }[];
}

/** What the model returns; the API holds it to answerSchema. */
export interface ModelAnswer {
  on_topic: boolean;
  layout: Layout;
  lead: string;
  /** A question about his best work, whose answer depends on the role. */
  depends_on_role?: boolean;
  /** For fit: the main work the role does, checked before the requirements. Its ask is empty for anything else. */
  core_work?: ModelItem;
  items: ModelItem[];
  /** Questions the visitor might ask next. `item`: the ask of the item it follows from, or empty for the whole answer. */
  follow_ups?: { question: string; item: string }[];
}

/** The JSON schema the model's answer must follow. Ids are an enum, so it can't cite one that doesn't exist. */
export function answerSchema(ids: string[]) {
  const obj = (properties: Record<string, unknown>) => ({ type: 'object', properties, required: Object.keys(properties), additionalProperties: false });
  const judged = {
    // Evidence comes before match: the model writes the fields in this order, so it judges the quotes it has chosen.
    // With match first, 5 of 6 answers to one posting overstated a direct match; with this order, 1 of 12 (2026-12-23).
    // A rule saying so in the instructions as well made 11 of 12 leave a requirement off the search, so there is none.
    evidence: {
      type: 'array',
      items: obj({ id: { type: 'string', enum: ids }, quote: { type: 'string', description: 'Copied word for word from that fact.' } }),
    },
    match: { type: 'string', enum: [...MATCHES], description: 'What the quotes above show about the ask: the thing itself (direct), related work (closest) or nothing (none).' },
    note: { type: 'string', description: 'For closest only: how the evidence relates, and what it does not say. Empty otherwise.' },
  };
  return obj({
    on_topic: { type: 'boolean', description: 'False for a question that is not about his career.' },
    layout: { type: 'string', enum: [...LAYOUTS] },
    lead: { type: 'string', description: 'For the answer layout: one short sentence answering the question, saying only what the quotes say, and nothing about what the site does not cover (code adds that). Empty for fit, or when nothing asked is on the site.' },
    depends_on_role: { type: 'boolean', description: 'True only when the question asks for his best or most impressive work, which depends on the role. Code then asks what role they are hiring for.' },
    // A field of its own, so it can't be skipped: asked to fit a role by three skills the site doesn't show, answers that
    // left out the work itself passed 1 of 8, and those that gave it 17 of 17 (2026-12-28).
    core_work: {
      ...obj({
        ask: { type: 'string', description: 'A few words naming the main work someone in the role does, from its title and description, such as "building backend services". Empty for the answer layout.' },
        ...judged,
      }),
      description: 'For the fit layout: the main work of the role itself, whether or not the question lists it as a requirement. Code shows it with the items, so do not repeat it there.',
    },
    items: {
      type: 'array',
      description: 'One per thing the question asks about, the most important first.',
      items: obj({
        ask: { type: 'string', description: 'A few words naming it, such as "Java" or "on-call experience".' },
        priority: {
          type: 'string',
          enum: [...PRIORITIES],
          description: "For a posting: required for its responsibilities and the qualifications it requires (basic, must-have), preferred for preferred, nice-to-have or bonus ones. Required for anything else.",
        },
        ...judged,
      }),
    },
    follow_ups: {
      type: 'array',
      description: `Up to ${FOLLOW_UPS.max} questions the visitor might ask next, which the site can answer in more detail. Empty when off topic.`,
      items: obj({
        question: { type: 'string', description: `As the visitor would ask it, in at most ${FOLLOW_UPS.maxWords} words.` },
        item: { type: 'string', description: 'The ask of the item it follows from, word for word, or empty when it follows from the whole answer.' },
      }),
    },
  });
}

export interface Quote {
  id: string;
  /** The site's own words, as they appear there. */
  text: string;
  url?: string;
  /** The heading it sits under on the site (blocks.ts), so a lifted-out line keeps its context. */
  section?: string;
}
export interface CitedItem {
  ask: string;
  /** The model's words, on a closest match only. */
  note?: string;
  quotes: Quote[];
}
/** A question shown for the visitor to ask next. `item`: the ask of the match it's shown under; none, at the end. */
export interface FollowUp {
  question: string;
  item?: string;
}
export interface CitedAnswer {
  layout: Layout;
  /** The model's one sentence on an "answer" layout, if it passed the checks; otherwise empty. */
  lead: string;
  direct: CitedItem[];
  closest: CitedItem[];
  notMentioned: string[];
  /** Ends by asking what role they're hiring for: a question about his best work, which depends on the role. */
  askRole?: boolean;
  /** The chat's limits ended its lookups early, so what it found nothing for is shown as not checked, not as missing. */
  cutShort?: boolean;
  /** Questions to ask next that passed the checks here; the Worker then keeps those Jev sorts as career (follow-ups.ts). */
  followUps?: FollowUp[];
}

/** A quote from his own words must be this long, so a fragment can't pass as evidence. */
export const MIN_QUOTE_WORDS = 4;

/** Quotes kept per thing asked about: the first ones, which the model is told to make its strongest. */
export const MAX_QUOTES = 2;

/** Matches each group shows at first (Razeen's rule: the top two or three); its button shows the rest. */
export const FIRST_SHOWN = 3;

/** The lead is one short sentence; longer, it is dropped. */
export const MAX_LEAD_WORDS = 40;

/** Words that rate him or his work. The lead may not use them: what the quotes say is the visitor's to weigh. */
const RATING = /\b(fit|fits|candidate|strong|stronger|strongest|ideal|perfect|excellent|impressive|great|exceptional|outstanding|extensive|expert|seasoned)\b/i;

const words = (s: string) => s.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Where these words appear in the text, in this order and as whole words, ignoring case and punctuation.
const phrase = (text: string, w: string[]) =>
  w.length ? text.match(new RegExp(`(?<![\\p{L}\\p{N}])[$]?${w.map(escape).join('[^\\p{L}\\p{N}]+')}%?(?![\\p{L}\\p{N}])`, 'iu'))?.[0] : undefined;

/**
 * The block's own words for a quote, or undefined if the quote isn't in it. Case, spacing and punctuation
 * may differ; the words and their order may not, and the quote must start and end on whole words. A fact
 * (dates, durations) is short and written by code, so it is shown whole, whatever part the model quoted; so is the
 * list entry a quote falls in, such as a degree with its school and honors (Razeen, 2026-12-09), or the email alone
 * from the contact line.
 */
export function findQuote(b: Block, quote: string): string | undefined {
  const w = words(quote);
  if (w.length === 0) return undefined;
  // The words must be there even when the whole is shown: a fact once passed with words it doesn't hold.
  if (b.kind === 'fact') return phrase(b.text, w) && b.text;
  if (b.kind === 'list') return b.text.split(LIST_SEPARATOR).find((entry) => phrase(entry, w)) ?? phrase(b.text, w);
  if (b.kind === 'claim' && w.length < MIN_QUOTE_WORDS && w.length < words(b.text).length) return undefined;
  return phrase(b.text, w);
}

/**
 * Names in a sentence that none of the sources contain: any capitalized word but the first of each sentence
 * (Kafka, LangChain, Google), unless it is one of `allowed`. A sentence's first word goes unchecked, since
 * every sentence starts with a capital.
 */
export function unknownNames(text: string, sources: string[], allowed: string[] = []): string[] {
  const ok = new Set(allowed.map((a) => a.toLowerCase()));
  const found = new Set<string>();
  for (const sentence of text.split(/(?<=[.!?])\s+/)) {
    const tokens = sentence.match(/[\p{L}\p{N}][\p{L}\p{N}+#.-]*[\p{L}\p{N}+#]|[\p{L}\p{N}]/gu) ?? [];
    // A compound such as "LLM-based" names only its capitalized parts.
    for (const t of tokens.slice(1).flatMap((x) => x.split('-'))) {
      if (!/\p{Lu}/u.test(t) || ok.has(t.toLowerCase())) continue;
      if (!sources.some((s) => phrase(s, [t]))) found.add(t);
    }
  }
  return [...found];
}

/**
 * The lead if it passes, otherwise empty: one short sentence, no rating, and no number (in digits) or name that
 * isn't in the answer's own quotes or the question. Whether its wording is faithful to the quotes, code can't
 * tell; the eval's judge checks that.
 */
export function checkLead(lead: string, sources: string[], allowed: string[] = []): string {
  if (!lead || words(lead).length > MAX_LEAD_WORDS || RATING.test(lead)) return '';
  if (ungroundedFigures(lead, sources).length || unknownNames(lead, sources, allowed).length) return '';
  return lead;
}

// Blocks that say what was asked, word for word: the evidence for something the model found nothing for, or whose
// quotes all failed. Not the site search, whose stems would count "production" as "product". Facts are left out;
// they're dates, not what he did. A one-word ask is looked for only in lists of names (skills, degrees), since in a
// sentence it is often an ordinary word: "Next" (Next.js) would match "the next source", a review finding Razeen marked
// real (2026-12-10).
// Never in the lines that say what he wants: "product strategy" is in his headline as part of the role he's after.
function search(all: Block[], ask: string): Quote[] {
  const w = words(ask);
  const where = (b: Block) => (w.length > 1 ? b.kind !== 'fact' : b.kind === 'skills' || b.kind === 'list');
  return all
    .filter((b) => !isWant(b.id) && where(b) && phrase(b.text, w))
    .slice(0, 2)
    .map((b) => ({ id: b.id, text: b.text, url: b.url, ...(b.section ? { section: b.section } : {}) }));
}

const isWant = (id: string) => (WANTS as readonly string[]).includes(id);

const holder = (b: Block | undefined, quote: string) => {
  const text = b && findQuote(b, quote);
  return b && text ? { b, text } : undefined;
};

// The block that holds a quote its cited block doesn't: the words are checked word for word all the same, only the
// id was wrong (a role's id with that role's bullet). Not facts, which are shown whole and would match a bare date.
const elsewhere = (all: Block[], quote: string) => {
  for (const b of all) if (b.kind !== 'fact') { const f = holder(b, quote); if (f) return f; }
  return undefined;
};

// The parts of a note that say what the site doesn't show ("The site doesn't show code reviews or Kafka."), and those
// that say a skill is only listed ("TypeScript is only on his skills list."). A quote check can't catch one that is
// wrong, and some named work that is on record (eval, 2026-12-24), so code looks each thing up.
const NOT_SHOWN = /^(.*\b(?:(?:doesn['’]t|don['’]t|does not|do not)\s+(?:show|mention|name|describe|include)|shows?\s+no|has\s+no|nothing\s+on)\s+)(.+?)([.;]?)$/i;
const ONLY_LISTED = /^(.+?)(\s+(?:is|are|appears?)\s+(?:only\s+on\s+his\s+skills\s+list|on\s+his\s+skills\s+list\s+only).*)$/i;
// Where a list of things ends and the sentence goes on: "C or C++, and his skills list names Python".
const GOES_ON = /,?\s+(?:and|but|so|though|although|while|which|since|because)\s+(?:he|his|the|it|its|this|that|these|they)\b.*$/i;
// Words that narrow the whole list: "him building public APIs or MCP tools", "APIs or SDKs for outside developers". The
// site may show APIs and still not those, so a list like this stays as written.
const NARROWED = /^(?:him|his)\s|\b(?:for|used|built|that|he|by|with|to|from|on|across|beyond|in(?!\s+use))\b/i;
const things = (s: string) => s.split(/,\s*(?:(?:and|or|nor)\s+)?|\s+(?:and|or|nor)\s+/).map((x) => x.trim()).filter(Boolean);

/**
 * The note without what it wrongly calls missing or only listed: each thing named is searched for (on-record.ts), and
 * one the site shows is taken out, with the whole sentence when nothing is left of it. `gaps` keeps both kinds, for the
 * eval's report. Done to the note rather than asked of the model: a separate field for what's missing made direct
 * matches with weak quotes go from 2 in 42 answers to 13 (eval, 2026-12-25).
 */
export function checkNote(c: Content, note: string, gaps: Gaps): string {
  const parts = note.split(/(?<=[.;])\s+/).map((part) => {
    const absent = part.match(NOT_SHOWN);
    const listed = absent ? null : part.match(ONLY_LISTED);
    if (!absent && !listed) return part;
    const rest = absent?.[2].match(GOES_ON)?.[0] ?? '';
    const list = absent ? absent[2].slice(0, absent[2].length - rest.length) : listed![1];
    const named = things(list);
    if (absent && NARROWED.test(list)) {
      gaps.absent.push(...named);
      return part;
    }
    const wrong = named.filter((t) => onRecord(c, t).status === 'shown');
    const right = named.filter((t) => !wrong.includes(t));
    gaps.onRecord.push(...wrong);
    gaps[absent ? 'absent' : 'listed'].push(...right);
    if (!wrong.length) return part;
    // Nothing left to say is missing: the sentence goes, unless it says more, which can't stand without its start.
    if (!right.length) return rest ? part : '';
    return absent ? `${absent[1]}${inWords(right, 'or')}${rest}${absent[3]}` : `${inWords(right, 'and')}${right.length > 1 ? listed![2] : listed![2].replace(/^\s+are\b/, ' is').replace(/^\s+appear\b/, ' appears')}`;
  });
  return parts.filter(Boolean).join(' ').replace(/;$/, '.');
}

/** What the model called missing, as code sorted it: not on the site, only on the skills list, or on record after all. */
export interface Gaps {
  absent: string[];
  listed: string[];
  onRecord: string[];
}

/**
 * Checks the model's answer and sorts it into the three groups. `quoted` counts the quotes given for a direct or
 * closest match, and `dropped` those that failed: on no block of the site (the cited one first), or too short to
 * mean anything.
 * `leadDropped`: the model wrote a lead and the checks dropped it. `question` is the visitor's, for the lead's
 * checks only: a name or number the visitor used may be repeated.
 */
export function citeAnswer(c: Content, a: ModelAnswer, now: Date, question = '') {
  const gaps: Gaps = { absent: [], listed: [], onRecord: [] };
  const all = citable(c, now);
  const index = new Map(all.map((b) => [b.id, b]));
  const layout: Layout = String(a.layout).toLowerCase() === 'answer' ? 'answer' : 'fit'; // enum casing may change
  const out: CitedAnswer = { layout, lead: '', direct: [], closest: [], notMentioned: [] };
  // The skills list's note, unless a write-up's tags show the skill in use after all (TypeScript, on his AWS monitoring).
  const onlyListed = (ask: string) => (onRecord(c, ask).status === 'shown' ? {} : { note: SKILL_ONLY_NOTE });
  let dropped = 0;
  let quoted = 0;
  // The role's main work first, then what it requires, then what it prefers. An item that repeats the main work is dropped.
  const core = layout === 'fit' && a.core_work && plainText(a.core_work.ask) ? [a.core_work] : [];
  const same = (x: ModelItem) => core.some((m) => plainText(m.ask).toLowerCase() === plainText(x.ask).toLowerCase());
  const items = layout === 'fit'
    ? [...core, ...a.items.filter((x) => !same(x)).sort((x, y) => Number(x.priority === 'preferred') - Number(y.priority === 'preferred'))]
    : a.items;
  for (const item of items) {
    const ask = plainText(item.ask);
    if (!ask) continue;
    const quotes: Quote[] = [];
    if (item.match !== 'none') {
      for (const e of item.evidence) {
        quoted++;
        const cited = index.get(e.id.toLowerCase()); // the API may change an enum value's capitalization
        const found = holder(cited, e.quote) ?? elsewhere(all, e.quote);
        // For a role, what he wants never shows he has done it. It may still be a closest match, with the note saying so.
        if (!found || (layout === 'fit' && item.match === 'direct' && isWant(found.b.id))) dropped++;
        else if (!quotes.some((q) => q.id === found.b.id && q.text === found.text)) quotes.push({ id: found.b.id, text: found.text, url: found.b.url, ...(found.b.section ? { section: found.b.section } : {}) });
      }
    }
    const note = plainText(item.note);
    // The skills list shows he lists a skill, not that he used it: alone, it is a closest match at most.
    const used = quotes.filter((q) => index.get(q.id)!.kind !== 'skills');
    if (item.match === 'direct' && used.length) out.direct.push({ ask, quotes: used.slice(0, MAX_QUOTES) });
    else if (item.match === 'direct' && quotes.length) out.closest.push({ ask, ...onlyListed(ask), quotes: quotes.slice(0, MAX_QUOTES) });
    else if (item.match === 'closest' && quotes.length) {
      const checked = checkNote(c, note, gaps);
      out.closest.push({ ask, ...(checked ? { note: checked } : {}), quotes: quotes.slice(0, MAX_QUOTES) });
    }
    else {
      // Its other names too (same-terms.ts): "CI/CD" is on record as a deployment pipeline.
      const found = [ask, ...otherWays(ask)].map((w) => search(all, w)).find((x) => x.length) ?? [];
      const skillsOnly = found.length > 0 && found.every((q) => index.get(q.id)!.kind === 'skills');
      if (found.length) out.closest.push({ ask, ...(skillsOnly ? onlyListed(ask) : {}), quotes: found });
      else out.notMentioned.push(ask);
    }
  }
  // When nothing was found, the line pointing to his email says it all (Razeen, 2026-12-08), so there is no lead.
  const found = out.direct.length + out.closest.length > 0;
  const lead = layout === 'answer' && found ? plainText(a.lead ?? '') : '';
  // The lead may name what the quotes say, and the employer and skill tags of each quoted line (Razeen, 2026-12-09:
  // employers "as long as accurate"; the tags are how the site records what isn't in a line's words).
  const shown = [...out.direct, ...out.closest].flatMap((i) => i.quotes);
  const employers = employerOf(c);
  const tags = skillsOfLine(c);
  const about = shown.flatMap((q) => [...(employers.get(q.id) ?? []), ...(tags.get(q.id) ?? [])]);
  const sources = [...shown.map((q) => q.text), ...about, question];
  out.lead = checkLead(lead, sources, words(c.profile.name));
  if (layout === 'answer' && found && a.depends_on_role === true) out.askRole = true;
  const followUps = pickFollowUps(a.follow_ups ?? [], out, sources, question, words(c.profile.name));
  if (followUps.length) out.followUps = followUps;
  return { cited: out, dropped, quoted, leadDropped: lead !== '' && out.lead === '', gaps };
}

/**
 * The follow-ups that pass, the first FOLLOW_UPS.max of them. Each is held to the lead's rules, since it reads as the
 * site's words: no rating, and no number or name the answer's quotes or the question don't hold. One tied to a match
 * goes under it, so that match must have quotes: one tied to something the site doesn't cover would only lead to
 * "not on the site" again. A follow-up tied to nothing goes at the end, even when nothing was found (Razeen,
 * 2026-12-12). One too long for a button, the visitor's own question again, or a repeat is dropped.
 */
function pickFollowUps(given: { question: string; item: string }[], a: CitedAnswer, sources: string[], question: string, allowed: string[]): FollowUp[] {
  const key = (s: string) => words(s).join(' ');
  const matches = new Map([...a.direct, ...a.closest].map((i) => [key(i.ask), i.ask]));
  const seen = new Set([key(question)]);
  const kept: FollowUp[] = [];
  for (const f of given) {
    const text = plainText(f.question ?? '');
    const tied = key(plainText(f.item ?? ''));
    const item = tied ? matches.get(tied) : undefined;
    if (tied && !item) continue;
    if (words(text).length > FOLLOW_UPS.maxWords || text.length > FOLLOW_UPS.maxChars || seen.has(key(text))) continue;
    if (!checkLead(text, sources, allowed)) continue;
    seen.add(key(text));
    kept.push({ question: text, ...(item ? { item } : {}) });
    if (kept.length === FOLLOW_UPS.max) break;
  }
  return kept;
}

/**
 * From the model's answer to what the visitor reads. Shared by the chat and the eval, so the eval grades exactly
 * what a visitor would see.
 */
export function finishAnswer(c: Content, a: ModelAnswer, now: Date, question = '', cutShort = false) {
  if (!a.on_topic) return { kind: 'off_topic' as const, text: OFF_TOPIC_REPLY, dropped: 0, quoted: 0, leadDropped: false };
  const { cited, dropped, quoted, leadDropped, gaps } = citeAnswer(c, a, now, question);
  if (cutShort) cited.cutShort = true;
  if (isEmpty(cited)) return { kind: 'incomplete' as const, text: '', dropped, quoted, leadDropped };
  return { kind: 'answer' as const, text: answerText(cited), cited, dropped, quoted, leadDropped, gaps };
}

/**
 * What a posting's answer can show while the rest is written, checked as the whole will be. Only what won't move or
 * change later: preferred items wait, since code puts them after every required one; closest matches wait until the
 * direct ones shown first are in; and what the site doesn't cover comes last. Undefined while there is nothing to show,
 * and for the "answer" layout: its lead comes first and is checked against all its quotes.
 */
export function matchesSoFar(c: Content, a: ModelAnswer, now: Date): CitedAnswer | undefined {
  if (!a.on_topic || String(a.layout).toLowerCase() !== 'fit') return undefined;
  const { cited } = citeAnswer(c, { ...a, items: a.items.filter((i) => i.priority !== 'preferred'), follow_ups: [] }, now);
  if (!cited.direct.length) return undefined;
  return { ...cited, closest: cited.direct.length >= FIRST_SHOWN ? cited.closest : [], notMentioned: [] };
}

export const isEmpty = (a: CitedAnswer) => !a.direct.length && !a.closest.length && !a.notMentioned.length;

/** A button that asks a question: it shows `label` and sends `question`. */
export interface Ask {
  label: string;
  question: string;
}

/**
 * One part of an answer as shown, in order. The page draws these; answerText writes them as plain text. `asks` are
 * buttons the page draws after a text, or in place of a list's bullets; plain text leaves them out, and the
 * follow-ups too. An item's `marked` is set for a posting: the page then marks how well it matches. `more` holds the
 * rest of a group, which the page shows where its button was.
 */
export type Match = 'direct' | 'closest';
export type Part =
  | { kind: 'text'; role: 'lead' | 'group-name' | 'ask-him' | 'ask-role'; text: string; asks?: Ask[] }
  | { kind: 'item'; match: Match; marked: boolean; label?: string; note?: string; quotes: Quote[] }
  | { kind: 'more'; match: Match; count: number; rest: Part[] }
  | { kind: 'list'; heading: string; items: string[]; asks?: Ask[] }
  | { kind: 'follow-ups'; questions: string[] };

/**
 * An answer's parts. "fit": the three groups. "answer": the lead, his lines with no heading over the direct matches
 * (nor a label, when one thing was asked and found), closest matches under their heading, and what the site doesn't
 * cover in one line that points to his email (with no lead, when that is all there is). An answer about his best work
 * ends by asking what role they hire for. Each group shows its first FIRST_SHOWN matches, in the model's order
 * (strongest first), and one button for the rest (Razeen, 2026-12-28); a single one left just shows, since a button
 * takes as much room. A match's follow-ups come right after it (Razeen, 2026-12-12); those tied to no match, last.
 * `writing`: more may come (matchesSoFar), so a full group keeps its button, with a count of 0 until there is a rest.
 */
export function parts(a: CitedAnswer, writing = false): Part[] {
  const fit = a.layout === 'fit';
  // A best-work answer's labels name the kind of role each suits: they always show.
  const labeled = fit || a.askRole || a.direct.length !== 1 || a.closest.length > 0 || a.notMentioned.length > 0;
  const group = (match: Match, items: CitedItem[]): Part[] => {
    if (!items.length) return [];
    const heading = fit || match === 'closest' ? GROUP_NAMES[match] : undefined;
    const draw = (some: CitedItem[]) =>
      some.flatMap((i): Part[] => [
        { kind: 'item', match, marked: fit, ...(labeled ? { label: i.ask } : {}), ...(i.note ? { note: i.note } : {}), quotes: i.quotes },
        ...followUps(i.ask),
      ]);
    const first = items.length > FIRST_SHOWN + (writing ? 0 : 1) ? FIRST_SHOWN : items.length;
    const rest = items.slice(first);
    return [
      ...(heading ? [{ kind: 'text', role: 'group-name', text: heading } as const] : []),
      ...draw(items.slice(0, first)),
      ...(rest.length || (writing && first === FIRST_SHOWN) ? [{ kind: 'more', match, count: rest.length, rest: draw(rest) } as const] : []),
    ];
  };
  const followUps = (item?: string): Part[] => {
    const questions = (a.followUps ?? []).filter((f) => f.item === item).map((f) => f.question);
    return questions.length ? [{ kind: 'follow-ups', questions }] : [];
  };
  // What the limits cut off can still be asked about: one button for each (Razeen, 2026-12-10).
  const asks = a.cutShort ? { asks: a.notMentioned.map((x) => ({ label: x, question: askAbout(x) })) } : {};
  const missing: Part[] = !a.notMentioned.length
    ? []
    : fit
      ? [{ kind: 'list', heading: a.cutShort ? NOT_CHECKED_HEADING : GROUP_NAMES.notMentioned, items: a.notMentioned, ...asks }]
      : [{ kind: 'text', role: 'ask-him', text: a.cutShort ? notChecked(a.notMentioned) : notOnSite(inWords(a.notMentioned, 'or')), ...asks }];
  return [
    ...(!fit && a.lead ? [{ kind: 'text', role: 'lead', text: a.lead } as const] : []),
    ...group('direct', a.direct),
    ...group('closest', a.closest),
    ...missing,
    ...(a.askRole ? [{ kind: 'text', role: 'ask-role', text: ROLE_QUESTION } as const] : []),
    ...followUps(undefined),
  ];
}

/**
 * The answer as plain text, whole: what the chat history and the eval read. "Show more" is the page's, so the eval
 * grades what it shows, and a follow-up knows everything the answer holds (Razeen, 2026-12-09).
 */
export function answerText(a: CitedAnswer): string {
  const q = (x: Quote) => `“${x.text}”${x.section ? ` (${x.section})` : ''}`;
  const text = (p: Part): string => {
    switch (p.kind) {
      case 'text':
        return p.text;
      case 'item': {
        const head = p.label && p.note ? `${p.label}: ${p.note}` : (p.label ?? p.note);
        return [...(head ? [head] : []), ...p.quotes.map((x) => `- ${q(x)}`)].join('\n');
      }
      case 'list':
        return [p.heading, ...p.items.map((x) => `- ${x}`)].join('\n');
      case 'more':
        return whole(p.rest);
      case 'follow-ups':
        return '';
    }
  };
  const whole = (all: Part[]): string => all.filter((p) => p.kind !== 'follow-ups').map(text).join('\n\n');
  return whole(parts(a));
}
