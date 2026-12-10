// The site chat's fixed settings and wording, in one place. The Worker, the /ask page and the tests
// all read them from here.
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
// What the page shows while an answer is written, and when it changes. A job posting takes about 20 seconds,
// since each requirement is looked up on the site (eval, 2026-12-10). Draft wording, for Razeen to approve.
export const WAIT = { first: 'Thinking…', later: 'Checking it against the site. A job posting can take up to half a minute.', afterMs: 5000 } as const;
export const LOAD_FAILED_REPLY = `The chat couldn't load. Reload the page, or email me at ${EMAIL}.`;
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
// An answer shows its first few matches in full and the rest as one line each: what was asked, a closest match's
// note (so the line says what the site doesn't show) and source pills. The button shows the quotes.
export const SHOW_MORE = 'Show more';
export const MORE_OFFER = 'Show more for the full details on the rest.';
// For what the site doesn't cover, an answer says so and points to his email instead of guessing (Razeen's
// wording, 2026-12-08). `things` names what was asked, as "visa sponsorship" or "Kafka or Go".
export const notOnSite = (things: string) =>
  `There doesn't seem to be anything on the website about ${things}. You can always reach Razeen at ${EMAIL}.`;
// When the chat's limits end its lookups early, what it found nothing for may not have been checked, so it is said
// that way rather than called missing from the site (Razeen, 2026-12-10). Draft wording, for Razeen to approve.
export const NOT_CHECKED_HEADING = "Didn't get to these. Ask about them on their own";
export const notChecked = (things: string) => `I didn't get to ${things} within my limits. Ask about it on its own.`;

export const LIMITS = { questionChars: 12_000, historyMessages: 4, historyChars: 20_000 };

/**
 * The answering model and its caps. Each call's output, the tool rounds and the tools per round are all bounded.
 * Sonnet since 2026-12-07 (Razeen's call): on the same 9 eval cases it passed 23/27 against Haiku's 6/27.
 * 16,000 output tokens a call since 2026-12-10 (Razeen's call, the eval's own cap): Sonnet 5.5 thinks by default,
 * thinking counts toward the cap, and a posting's answer alone reached about 3,400 tokens in the eval, so 2,000 cut
 * answers off. A call pays for what it writes, not for the cap; the cap sets each question's reservation (budget.ts).
 */
export const ANSWER = { model: 'claude-sonnet-5-5', maxTokens: 16000, maxToolRounds: 5, maxToolsPerRound: 5, effort: 'medium' } as const;

/** Where the /ask page sends questions. A GET there returns whether the chat is on and the Turnstile site key. */
export const CHAT_PATH = '/api/chat';
