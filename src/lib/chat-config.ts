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
export const LOAD_FAILED_REPLY = `The chat couldn't load. Reload the page, or email me at ${EMAIL}.`;
export const EARLY_VERSION_NOTE =
  "Early version. It should only answer from what's on this site, mostly my résumé, and it can still get things wrong.";

/** What a visitor may send. Job postings get pasted, so questions can be long. */
export const LIMITS = { questionChars: 12_000, historyMessages: 4, historyChars: 20_000 };

/**
 * The answering model and its caps. Each call's output, the tool rounds and the tools per round are all bounded.
 * Sonnet since 2026-12-07 (Razeen's call): on the same 9 eval cases it passed 23/27 against Haiku's 6/27.
 */
export const ANSWER = { model: 'claude-sonnet-5-5', maxTokens: 2000, maxToolRounds: 5, maxToolsPerRound: 5, effort: 'medium' } as const;

/** Where the /ask page sends questions. A GET there returns whether the chat is on and the Turnstile site key. */
export const CHAT_PATH = '/api/chat';
