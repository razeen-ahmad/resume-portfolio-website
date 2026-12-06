// The MCP tools, described once. The server sends `forAgents` to AI assistants; the /mcp page
// shows `forPeople`. Adding or renaming a tool here updates both.
export const TOOLS = {
  get_profile: {
    title: 'Profile',
    forAgents: 'Headline, summary, what kind of work he is looking for, location and availability, education and skills.',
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
      'Results are ranked; "partial" marks facts that match only part of the query. Returns facts with their sources. ' +
      'An empty result means the site has no record of it, not that he lacks it. ' +
      'For broad questions (leadership, 0 to 1 work, ambiguity), call get_resume and judge from the full record instead.',
    forPeople: 'Search for a technology or kind of work, e.g. “Java” or “agents”',
  },
  get_resume: {
    title: 'Résumé',
    forAgents:
      'Full career history, newest first: roles with dates, highlights (each with its source) and project ids for get_project, ' +
      'plus education, skills and a link to the web version.',
    forPeople: 'Full career history with sources, plus education and skills',
  },
  get_contact: {
    title: 'Contact',
    forAgents: 'How to reach him, and what he is open to.',
    forPeople: 'How to reach me and what I’m open to',
  },
} as const;

export type ToolName = keyof typeof TOOLS;
