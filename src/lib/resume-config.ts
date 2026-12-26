// The résumé download's wording and limits (the /resume page and src/worker/resume.ts), in one place. A visitor picks
// a kind of role, pastes a posting, or skips to the standard résumé (Razeen, 2026-12-25).
import { EMAIL, LIMITS } from './chat-config.ts';

/** Where the page sends a pasted posting. */
export const RESUME_PATH = '/api/resume';
export const STANDARD_PDF = '/resume.pdf';
export const versionPdf = (id: string) => `/resumes/${id}.pdf`;
/** Every version downloads under this name: a recruiter needs his name on it, not which version it is. */
export const PDF_NAME = 'Razeen Ahmad Resume.pdf';

/** A posting may be as long as the chat allows. */
export const POSTING_CHARS = LIMITS.questionChars;

// DRAFT wording, not yet approved by Razeen (2026-12-25).
export const DOWNLOAD = {
  ask: 'What are you hiring for?',
  paste: 'Paste a job posting',
  skip: 'Skip, just download the standard résumé',
  label: 'Job posting',
  placeholder: 'Paste the job posting here',
  send: 'Find the best fit',
  working: 'Reading the posting…',
  // Never "tailored to your posting": it's the closest of a few ready-made versions.
  fits: (name: string) => `Closest fit: ${name}`,
  none: "None of my role-specific résumés fit that closely, so here's my standard one.",
  download: 'Download PDF',
} as const;
export const POSTING_PAUSED = 'Matching a posting is paused for now. Pick a kind of role above, or download the standard résumé.';
export const POSTING_ERROR = `Something went wrong reading that. Pick a kind of role above, or email me at ${EMAIL}.`;
