// What an empty search says, so an assistant reads the whole résumé before calling something missing: the search
// matches words, and the site may say it in others ("$0.10/month" for "cost"). Razeen approved it and find_experience's
// description below, 2026-12-10.
export const NO_MATCH_NOTE =
  "No line on the site uses these words. It may say it in other words: read get_resume before saying the site doesn't cover it.";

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
    forAgents: 'Full write-up of one project: context, what he did, results, skills. Ids come from get_resume or find_experience.',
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
