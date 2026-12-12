// What the chat page says while an answer is written (Razeen's rules, 2026-12-11; test/wait.test.ts checks them):
// a phrase for each lookup the chat makes, as it makes it, and which phrase shows next.
import { STEP_MAX_WORDS, STEPS } from './chat-config.ts';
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

/** The template filled with as many of `text`'s words as keep the phrase within STEP_MAX_WORDS, marking a cut. */
function fill(template: (text: string) => string, text: string): string {
  const room = STEP_MAX_WORDS - (words(template('x')).length - 1);
  const given = words(text);
  return template(given.length > room ? `${given.slice(0, room).join(' ')}…` : given.join(' '));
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
    case 'get_resume':
    case 'get_profile':
    case 'get_contact':
      return STEPS[name];
    default:
      return undefined;
  }
}
