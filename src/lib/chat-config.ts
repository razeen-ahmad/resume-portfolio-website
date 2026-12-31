// The site chat's fixed settings and wording, in one place. The Worker, the /ask page and the tests
// all read them from here.
import { REPO_URL } from './config.ts';
import type { ModelName } from './providers.ts';

export const EMAIL = 'hello@razeenahmad.com';

/** Razeen's words (2026-12-07). Claude is told to reply with exactly this too, so the page can tell it apart. */
export const OFF_TOPIC_REPLY =
  "This tool is only meant for questions related to understanding Razeen's work history and portfolio. " +
  `Try asking another question related to that! If you think this is a bug, email me at ${EMAIL}.`;

// Razeen approved these as written (2026-12-07).
export const PAUSED_REPLY = `The chat is paused for now. You can still email me at ${EMAIL}.`;
export const NOT_HUMAN_REPLY = "Couldn't confirm you're not a bot. Reload the page and try again.";
export const ERROR_REPLY = `Something went wrong answering that. Try again, or email me at ${EMAIL}.`;
export const INCOMPLETE_REPLY = "I couldn't finish that answer within my limits. Try a narrower question.";
// The fixed replies for messages Jev's check finds are about the site, a greeting or thanks (src/lib/gate.ts), instead
// of asking Claude: only Jev's check is paid for, and they're to be revisited with usage data. Razeen's words for the
// site and the greeting, 2026-12-11 ("Its answers" was "Every response", which answers that find nothing don't do).
export const SITE_REPLY =
  "This chat works by referencing Razeen's resume and other career/project data hosted on this website! Its answers " +
  `link back to the specific resume lines that back them up. You can take a look at the GitHub repo for more of the technical details: ${REPO_URL}`;
export const GREETING_REPLY =
  "Hey! We're glad you're here to check out Razeen's website :) Feel free to ask any specific questions about Razeen or his " +
  'career. Or just look around!';
// Razeen's pick for thanks, 2026-12-11.
export const THANKS_REPLY = 'Happy to help!';
// Razeen's line for reaching him (2026-12-08). Also the whole reply to a request of him that the site has nothing on,
// such as reviewing a visitor's résumé (2026-12-11).
export const CONTACT_REPLY = `You can always reach Razeen at ${EMAIL}.`;
// What the page shows while an answer is written, and when it changes: what is happening, never how long it will
// take (Razeen approved, 2026-12-10: the timings only pace the progress bar).
export const WAIT = {
  // One every few seconds, in random order, so the page shows it's working (Razeen, 2026-12-10). Each must be true at
  // any moment of the wait, so none says the answer is being written. Razeen approved all five, 2026-12-10.
  phrases: [
    'Looking through his work…',
    'Checking each part of your question against the site…',
    'Searching his roles and skills…', // not "projects" until the site has project entries
    'Matching your question to his experience…',
    'Finding the lines that answer it…',
  ],
  everyMs: 4000, // Razeen, 2026-12-10
  // Once 9 in 10 answers would be done (progress.ts), these take over, so a slow answer doesn't look stuck: the first
  // says so, then the rest come in random order like the phrases. Razeen approved all four, 2026-12-10.
  slowPhrases: [
    'This one is taking longer than most. Still checking…',
    'Some answers need more lookups. Still going…',
    'Every quote is checked against the site before you see it…',
    'Still working on it. Thanks for waiting…',
  ],
} as const;
// What the wait says for each lookup, as the chat makes it: one per tool, in the present tense (Razeen, 2026-12-11).
// Each says what it looks at, never what it found. A project goes by its id, as words (2026-12-12): every project
// has one, it's short, and it never changes once public, so none needs a name written for this.
export const STEPS = {
  find_experience: (query: string) => `Searching his experience for “${query}”…`,
  get_project: (name: string) => `Opening the ${name} project…`,
  match_requirements: 'Checking each requirement against his record…',
  get_resume: 'Reading his résumé…',
  get_profile: 'Checking his profile…',
  get_contact: 'Looking up how to reach him…',
} as const;
/**
 * A lookup's phrase is at most this many words, and this many characters, so it types in within about 2 s and takes
 * at most two lines: longer search words or project ids are cut (Razeen, 2026-12-12).
 */
export const STEP_MAX_WORDS = 8;
export const STEP_MAX_CHARS = 70;
export const LOAD_FAILED_REPLY = `The chat couldn't load. Reload the page, or email me at ${EMAIL}.`;
/**
 * Before the first question, pills that ask for the visitor (Razeen, 2026-12-10): `question` is sent as if typed;
 * the last opens the box for a pasted job posting instead.
 */
export const starters = (firstName: string) =>
  [
    { label: `Who is ${firstName}?`, question: `Who is ${firstName}?` },
    { label: "What's the biggest system he's worked on?", question: "What's the biggest system he's worked on?" },
    { label: 'Paste a job posting to see how he fits.', question: '' },
  ] as const;
export const PASTE_PLACEHOLDER = 'Paste the job posting here';
export const EARLY_VERSION_NOTE =
  "Early version. It should only answer from what's on this site, mostly my résumé, and it can still get things wrong.";

/** What a visitor may send. Job postings get pasted, so questions can be long. */
// An answer's three groups (Razeen, 2026-12-07). The second holds the model's own reading, each with the quote
// it rests on; the third means the site doesn't say it, not that he lacks it.
export const GROUP_NAMES = { direct: 'Direct match', closest: 'Closest match', notMentioned: 'Not mentioned on the site' } as const;
// The end of an answer about his best work, which depends on the role (Razeen, 2026-12-08: his rule asks back).
export const ROLE_QUESTION = 'What role are you hiring for? Paste the job posting to see where his work matches.';
// Shown when the only evidence for something is the skills list. Razeen, 2026-12-08: a listed skill is one he has
// used, but alone it is not a direct match, because nothing yet shows what that use looked like.
export const SKILL_ONLY_NOTE = "Listed in his skills. No project write-up or post on the site shows how he's used it yet.";
// Each group of an answer shows its first few matches and one button for the rest, which appear where the button was
// (Razeen, 2026-12-28). It says how many are left, so nobody takes the first few for all of them.
export const showMore = (n: number) => `Show ${n} more`;
// A long question, such as a pasted job posting, shows its first 3 lines (site.css, .clamped) and a button for the
// rest, so the answer stays in view (Razeen, 2026-12-10).
export const SHOW_ALL = 'Show all';
export const SHOW_LESS = 'Show less';
// For what the site doesn't cover, an answer says so and points to his email instead of guessing (Razeen's
// wording, 2026-12-08). `things` names what was asked, as "visa sponsorship" or "Kafka or Go".
export const notOnSite = (things: string) => `There doesn't seem to be anything on the website about ${things}. ${CONTACT_REPLY}`;
// When the chat's limits end its lookups early, what it found nothing for may not have been checked, so it is said
// that way rather than called missing from the site, with a button for each that asks about it (Razeen's wording,
// 2026-12-10, his pick of the button's question, and his OK on the wording for several things).
export const NOT_CHECKED_HEADING = "Didn't get to these. For more details, ask about them next!";
/** Things named in a sentence: "a", "a or b", "a, b or c" (or "and"). */
export const inWords = (xs: string[], joiner: 'and' | 'or') =>
  xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} ${joiner} ${xs.at(-1)}`;
export const notChecked = (things: string[]) =>
  things.length === 1
    ? `I ran out of lookups before ${things[0]}. Ask about ${things[0]} next and I'll check it.`
    : `I ran out of lookups before ${inWords(things, 'and')}. Ask about them next and I'll check them.`;
export const askAbout = (thing: string) => `What does his résumé show about ${thing}?`;

/**
 * What one request may hold. 25,000 characters a question since 2026-12-22 (Razeen; it was 12,000): one of the eval's
 * seven postings is 21,292 characters, with its tech stack past the old cut. The history holds the longest question
 * and 8,000 characters of answer, so a follow-up on a long posting still has the posting.
 */
export const LIMITS = { questionChars: 25_000, historyMessages: 4, historyChars: 33_000 };

/**
 * Questions shown under an answer for the visitor to ask next (Razeen, 2026-12-10 and 12-12): at most `max`, each at
 * most `maxWords` words, so it fits a button. `maxChars` only bounds what checking them can cost, set aside before
 * they're written (follow-ups.ts); a question within the word cap is far shorter.
 */
export const FOLLOW_UPS = { max: 3, maxWords: 12, maxChars: 120 } as const;

// A paste longer than the box holds: the page says so at once, and again above the answer (Razeen approved both,
// 2026-12-10).
const LIMIT_CHARS = LIMITS.questionChars.toLocaleString('en-US');
export const pasteCut = (cut: number) =>
  `Only the first ${LIMIT_CHARS} characters fit. The last ${cut.toLocaleString('en-US')} of your paste won't be checked. Trim parts like benefits or legal text to fit.`;
export const CUT_ANSWER_NOTE = `This covers the first ${LIMIT_CHARS} characters of what you pasted.`;

/**
 * The model behind the chat and the résumé match: any one listed in providers.ts, which holds all else a switch needs.
 * GPT-6.2 Sol since 2026-12-30 (Razeen's call): on 13 unseen postings, judged blind, it won 11 against Sonnet 5.5's 2, with
 * as many mistakes (2 each), in 79 s against 28 s.
 */
export const MODEL: ModelName = 'gpt-6.2-sol';

/**
 * The answering model and its caps. Each call's output, the tool rounds and the tools per round are all bounded.
 * Sonnet since 2026-12-07 (Razeen's call): on the same 9 eval cases it passed 23/27 against Haiku's 6/27.
 * 16,000 output tokens a call since 2026-12-10 (Razeen's call, the eval's own cap): Sonnet 5.5 thinks by default,
 * thinking counts toward the cap, and a posting's answer alone reached about 3,400 tokens in the eval, so 2,000 cut
 * answers off. A call pays for what it writes, not for the cap; the cap sets each question's reservation (budget.ts).
 *
 * Effort high since 2026-12-21 (Razeen): at medium a job posting's answer made about 4 lookups and left out requirements
 * the record covers (2 of 21 passed the eval); high made about 10 (8 of 21), for about twice the time and cost on a
 * posting (30 s, $0.13) and about 1 s and 1 cent more on other questions, which scored the same.
 */
export const ANSWER = { model: MODEL, maxTokens: 16000, maxToolRounds: 5, maxToolsPerRound: 5, effort: 'high' } as const;

/** Where the /ask page sends questions. A GET there returns whether the chat is on and the Turnstile site key. */
export const CHAT_PATH = '/api/chat';
