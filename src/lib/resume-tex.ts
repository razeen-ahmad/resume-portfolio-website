// Lays out a résumé version (content/resumes.yaml) in Razeen's own LaTeX: the template (resume/websiteresume.tex) with
// each job's bullets and the skills' order swapped, and everything else, the heading, dates and education, left as it is.
import { plainWords } from './checks.ts';
import type { Content, ResumeVersion } from './schema.ts';

const BULLETS = /( *\\cvitemstart\n)([\s\S]*?)( *\\cvitemend)/g;

/** A line as LaTeX. Content is plain text: anything LaTeX would read as a command stops the build. */
export function escapeTex(text: string): string {
  if (/[\\{}~^]/.test(text)) throw new Error(`can't set this line in LaTeX: "${text}"`);
  return text.replace(/[$%&#_]/g, '\\$&').replace(/"([^"]*)"/g, "``$1''");
}

export function versionTex(content: Content, version: ResumeVersion, template: string): string {
  const roles = content.timeline.chapters.flatMap((ch) => ch.roles);
  const items = template.split('\n').map((l) => l.trim()).filter((l) => l.startsWith('\\cvitem{'));
  // Every line the version may use: the résumé's own bullets as the template sets them, and the version-only ones.
  const tex = new Map<string, string>(content.resumes.lines.map((l) => [l.id, `\\cvitem{${escapeTex(l.text)}}`]));
  const jobOf = new Map<string, string>(); // a template bullet's words to the job it's under; internships share a list
  for (const r of roles) {
    for (const h of r.highlights) {
      if (h.pdf === false) continue;
      const item = items.find((i) => plainWords(i).includes(plainWords(h.text)));
      if (!item) throw new Error(`no bullet in the template for ${h.id}`);
      tex.set(h.id, item);
      jobOf.set(item, r.type === 'internship' ? 'earlier' : r.type === 'personal' ? 'projects' : r.id);
    }
  }

  const filled = new Set<string>();
  const withLines = template.replace(BULLETS, (_, start: string, old: string, end: string) => {
    const job = jobOf.get(old.trim().split('\n')[0].trim());
    if (!job) throw new Error('a bullet list in the template matches no job');
    if (job === 'projects') return `${start}${old}${end}`; // the same in every version
    filled.add(job);
    const ids = job === 'earlier' ? version.earlier : (version.roles[job] ?? []);
    return `${start}${ids.map((id) => `    ${tex.get(id)}\n`).join('')}${end}`;
  });
  const missed = Object.keys(version.roles).filter((r) => !filled.has(r));
  if (missed.length) throw new Error(`the template has no bullet list for ${missed.join(', ')}`);

  // The skills keep the template's words and take the version's order.
  const skills = withLines.split('\n').filter((l) => l.trim().startsWith('\\cvskill{'));
  const ordered = version.skills.map((name) => skills.find((l) => l.trim().startsWith(`\\cvskill{${name}}`)));
  if (new Set(ordered).size !== skills.length || ordered.length !== skills.length || ordered.includes(undefined)) throw new Error("the version's skills don't match the template's");
  let next = 0;
  return withLines.split('\n').map((l) => (skills.includes(l) ? ordered[next++]! : l)).join('\n');
}
