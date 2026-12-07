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
      'An empty result means the site has no record of it, not that he lacks it. ' +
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
  'rather than counting. For anything not covered, point to get_contact.';
