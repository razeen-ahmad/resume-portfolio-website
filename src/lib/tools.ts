// What an empty search says, so an assistant reads the whole résumé before calling something missing: the search
// matches words, and the site may say it in others ("$0.10/month" for "cost"). Razeen approved it and find_experience's
// description below, 2026-12-10.
export const NO_MATCH_NOTE =
  "No line on the site uses these words. It may say it in other words: read get_resume before saying the site doesn't cover it.";

// What match_requirements says with its matches. People can read this and the tools' descriptions too, in the app they
// connect to the MCP, so they are written for both (Razeen, 2026-12-22: the first version was too wordy to follow).
export const MATCH_NOTE =
  'These facts share words or skill tags with each item. They are possible matches, not proof. Check what each fact says, ' +
  'and open its project (get_project) before saying more than that. A fact from the skills list only shows he lists a ' +
  'skill; get_resume shows where he used it (used_in). An empty list means no fact shares those words; the site may ' +
  'still cover it in other words.';

// A role with no dates of its own (the early roles) says so, with the block's dates, so an assistant doesn't guess a
// year: the smaller model put Carlson Funds in 2023 (eval, 2026-12-10; Razeen chose this fix and approved the text).
export const undatedNote = (block: string, when: string) =>
  `The site gives no exact dates for this role, only those of the block it is in: ${block}, ${when}.`;

// The MCP tools, described once. The server sends `forAgents` to AI assistants (the site's own chat
// sends the same text to Claude); the /mcp page shows `forPeople`. Adding or renaming a tool here updates all three.
export const TOOLS = {
  get_profile: {
    title: 'Profile',
    forAgents:
      'Headline, summary, total full-time experience (computed from his role dates), what kind of work he is looking for, ' +
      'location and availability, education, and skills with where each is used on this site.',
    forPeople: 'Headline, summary, what I’m looking for, education, skills',
  },
  get_project: {
    title: 'Project detail',
    forAgents:
      'Full write-up of one project: the résumé line it expands (with its headline result), context, what he did, results, ' +
      'skills. Ids come from get_resume or find_experience.',
    forPeople: 'The full write-up of one project',
  },
  find_experience: {
    title: 'Find experience',
    forAgents:
      'Search roles, highlights, projects and skills for a technology or kind of work, e.g. "Java", "agents", "load testing". ' +
      'Results are ranked; "partial" marks facts that match only part of the query. Returns facts with their sources, ' +
      "each highlight's role with its dates and computed duration, and each skill with the bullets and projects that use it. " +
      'It matches words, not meaning: an empty result means no line uses those words, not that the site doesn\'t ' +
      'cover it, so read get_resume before saying it isn\'t there. ' +
      'For broad questions (leadership, 0 to 1 work, ambiguity), call get_resume and judge from the full record instead.',
    forPeople: 'Search for a technology or kind of work, e.g. “Java” or “agents”',
  },
  // 2026-12-21: a posting's answer searched 3 to 8 of its 20 or more requirements and missed what the record says in
  // other words. This searches every requirement in one call, by words, by tags (the skills each fact shows) and in
  // the assistant's own rewordings (src/lib/evidence.ts).
  match_requirements: {
    title: 'Match requirements',
    forAgents:
      'Find the facts that best match each item in a list, such as the skills and requirements in a job posting. Give each ' +
      'item once, and split a line that asks for several things. In "also", add 3 or 4 short phrases (2 to 5 words) his ' +
      'record might use for the same or related work. Returns the best facts for each, best first, with their text and where they are on the site.',
    forPeople: 'Match a list of requirements, such as a job posting’s, to the facts listed in my work history',
  },
  get_resume: {
    title: 'Résumé',
    forAgents:
      'Full career history, newest first: each employer and each role with dates and computed durations, each role ' +
      'marked full-time or internship, highlights (each with its source) and ' +
      'project ids for get_project, plus the full-time total, education, skills with where each is used, and a link to the web version. ' +
      'Quote the durations and total as given rather than counting from the dates.',
    forPeople: 'Full career history with sources, plus education and skills',
  },
  get_contact: {
    title: 'Contact',
    forAgents: 'How to reach him, and what he is open to.',
    forPeople: 'How to reach me and what I’m open to',
  },
} as const;

export type ToolName = keyof typeof TOOLS;

/** The MCP server's instructions to an AI assistant, also the base of the site chat's instructions. */
export const serverInstructions = (name: string) =>
  `Facts about ${name}'s career, for recruiters, hiring managers and engineers. ` +
  'Every fact carries a source (resume, linkedin, or razeen = written by him). Quote facts as given; do not infer ' +
  'details that are not in the results. Durations and the full-time total are computed from the dates: quote them ' +
  'rather than counting. For anything not covered, point to get_contact. ' +
  // Razeen, 2026-12-10: the rules the site's chat follows, which assistants through the MCP alone broke in the eval.
  "When the record doesn't show something, say the site doesn't show it, never that he lacks it or hasn't done it. " +
  "Don't add where, why or how something was done (in production, an alternative he weighed, a process) unless a " +
  'result says so. A skill on his skills list shows he lists it; only the bullets and projects in its used_in show ' +
  'it in use.';
