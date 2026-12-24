// What the chat page says while an answer is written (Razeen's rules, 2026-12-11; test/wait.test.ts checks them):
// a phrase for each lookup the chat makes, as it makes it, and which phrase shows next.
import { STEP_MAX_CHARS, STEP_MAX_WORDS, STEPS } from './chat-config.ts';
import { findProject } from './lookups.ts';
import type { Content } from './schema.ts';

export interface Wait {
  /** Each lookup's phrase so far, in the order the lookups happened. The same lookup twice gives the same phrase twice. */
  steps: readonly string[];
  /** Every phrase shown so far, in order: the last one is showing now. */
  shown: readonly string[];
  /** Past the time 9 in 10 answers take (progress.ts). */
  slow: boolean;
}

/** The fixed phrases: WAIT in chat-config.ts. */
export interface Phrases {
  phrases: readonly string[];
  slowPhrases: readonly string[];
}

/**
 * The phrase to show next, every WAIT.everyMs:
 * - a lookup's phrase not shown yet, oldest first; each one shows only once;
 * - otherwise a fixed phrase, looping, never the one showing now; past the slow point, the slow phrases instead,
 *   starting with the first, which says this one is slow.
 * `random`, from 0 up to 1, picks among the fixed phrases allowed, in list order: 0 picks the first.
 */
export function nextPhrase(wait: Wait, lists: Phrases, random: number): string {
  const waiting = wait.steps.find((p) => !wait.shown.includes(p));
  if (waiting) return waiting;
  const slowNotice = lists.slowPhrases[0];
  if (wait.slow && !wait.shown.includes(slowNotice)) return slowNotice;
  const now = wait.shown.at(-1);
  const allowed = (wait.slow ? lists.slowPhrases : lists.phrases).filter((p) => p !== now);
  return allowed[Math.floor(random * allowed.length)];
}

const words = (text: string) => text.trim().split(/\s+/).filter(Boolean);
const chars = (text: string) => [...text]; // by code point, so a cut never splits one

/**
 * The template filled with as much of `text` as keeps the phrase within STEP_MAX_WORDS and STEP_MAX_CHARS, marking a
 * cut. Too many characters (a long word, or a language written without spaces) cuts at the last whole word that fits,
 * or mid-word if there is none.
 */
function fill(template: (text: string) => string, text: string): string {
  const given = words(text);
  const room = STEP_MAX_WORDS - (words(template('x')).length - 1);
  let kept = given.slice(0, room).join(' ');
  let cut = given.length > room;
  const phrase = () => template(cut ? `${kept}…` : kept);
  if (chars(phrase()).length > STEP_MAX_CHARS) {
    cut = true;
    kept = chars(kept).slice(0, STEP_MAX_CHARS - chars(template('')).length - 1).join('');
    const space = kept.lastIndexOf(' ');
    if (space > 0) kept = kept.slice(0, space);
  }
  return phrase();
}

/** The phrase for one lookup, from the tool's name and what it was given; none for one it can't name. */
export function stepPhrase(c: Content, name: string, input: unknown): string | undefined {
  const given = typeof input === 'object' && input !== null ? (input as Record<string, unknown>) : {};
  switch (name) {
    case 'find_experience':
      return typeof given.query === 'string' && given.query.trim() ? fill(STEPS.find_experience, given.query) : undefined;
    case 'get_project': {
      const found = typeof given.id === 'string' ? findProject(c, given.id) : undefined;
      return found ? fill(STEPS.get_project, found.project.id.replaceAll('-', ' ')) : undefined;
    }
    case 'match_requirements':
    case 'get_resume':
    case 'get_profile':
    case 'get_contact':
      return STEPS[name];
    default:
      return undefined;
  }
}
