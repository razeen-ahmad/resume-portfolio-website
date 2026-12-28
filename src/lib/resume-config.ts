// The résumé download's wording and limits (the /resume page and src/worker/resume.ts), in one place. Download
// gives the standard résumé at once; pasting a posting gets the closest ready-made version (Razeen, 2026-12-27).
import { EMAIL, LIMITS } from './chat-config.ts';

/** Where the page sends a pasted posting. */
export const RESUME_PATH = '/api/resume';
export const STANDARD_PDF = '/resume.pdf';
export const versionPdf = (file: string) => `/resumes/${file}.pdf`;
/** Every version downloads under this name: a recruiter needs his name on it, not which version it is.
 * public/_headers sends the same name, for a browser that opens the file instead of saving it. */
export const PDF_NAME = 'Resume - Razeen Ahmad.pdf';

/** A posting may be as long as the chat allows. */
export const POSTING_CHARS = LIMITS.questionChars;

// Says the posting is matched to his experience, and never names or mentions the versions (Razeen, 2026-12-27). It
// doesn't say a résumé is made for the posting either: each one is written ahead of time. DRAFT, not yet approved.
export const DOWNLOAD = {
  download: 'Download PDF',
  ask: "Hiring for a role? Paste the posting to get a résumé with my most relevant experience first.",
  placeholder: 'Paste the job posting here',
  send: 'Get the résumé',
  working: 'Matching this role to the right experience from my work history…',
  fits: "Here's the résumé that best fits this role.",
  none: "Here's my résumé.", // nothing fits, such as a nursing job: it doesn't claim to
  matched: 'Download this résumé',
  // Starts the chat on the Ask page with the posting in it (handoff.ts); Razeen, 2026-12-28. The same button for any
  // posting, so it doesn't claim a fit. Answers took 18 to 63 seconds, half of them under 38 (2026-12-28).
  compare: 'See how I match each requirement',
  compareNote: 'Usually takes under a minute. You can ask follow-up questions.',
} as const;
/** What a posting got: the version that fits it, or the standard résumé, and the words for each. */
export const matchedResume = (file: string | null) =>
  file === null ? { href: STANDARD_PDF, text: DOWNLOAD.none } : { href: versionPdf(file), text: DOWNLOAD.fits };
export const POSTING_PAUSED = 'Matching a posting is paused for now. You can still download my résumé above.';
export const POSTING_ERROR = `Something went wrong reading that. Please try again, or email me at ${EMAIL}.`;
