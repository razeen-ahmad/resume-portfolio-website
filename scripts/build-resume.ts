// Builds the résumé PDFs from resume/*.tex with Tectonic (brew install tectonic).
//   node scripts/build-resume.ts           → public/resume.pdf, the website copy (public.tex), and public/resumes/<file>.pdf,
//                                            one for each version in content/resumes.yaml
//   node scripts/build-resume.ts --private → resume/Resume - Razeen Ahmad.pdf, your copy (private.tex)
// The website's are checked first: no private data (the same checks as the site content), and every bullet on the site
// must also be in the standard PDF. Each of the website's must fit one page (Razeen, 2026-12-25), or the build stops.
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { execFile } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { checkPrivateText, missingFromResume } from '../src/lib/checks.ts';
import { versionTex } from '../src/lib/resume-tex.ts';
import type { Content } from '../src/lib/schema.ts';
import { loadPrivateTerms } from './private-terms.ts';

const run = promisify(execFile);
const path = (p: string) => fileURLToPath(new URL(`../${p}`, import.meta.url));
const read = (p: string) => readFileSync(path(p), 'utf8');
const isPrivate = process.argv.includes('--private');
// The PDFs carry his Gmail (Razeen, 2026-12-28); the site itself still allows only the contact address.
const PDF_EMAIL = 'rahmad875@gmail.com';
const entry = isPrivate ? 'private.tex' : 'public.tex';

for (const f of [entry, 'websiteresume.tex']) {
  if (!existsSync(path(`resume/${f}`))) {
    console.error(`Missing resume/${f}. The résumé PDF can't be built without it.`);
    process.exit(1);
  }
}

/** Compiles the entry file around a body, copies the PDF out and returns how many pages LaTeX says it has. */
async function compile(body: string, out: string): Promise<number> {
  const dir = mkdtempSync(join(tmpdir(), 'resume-'));
  try {
    writeFileSync(join(dir, 'websiteresume.tex'), body);
    copyFileSync(path(`resume/${entry}`), join(dir, 'entry.tex'));
    await run('tectonic', ['-X', 'compile', '--keep-logs', 'entry.tex'], { cwd: dir });
    const pages = Number(/Output written on \S+ \((\d+) pages?/.exec(readFileSync(join(dir, 'entry.log'), 'utf8'))?.[1]);
    if (!pages) throw new Error(`couldn't read the page count of ${out}`);
    copyFileSync(join(dir, 'entry.pdf'), out);
    return pages;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const template = read('resume/websiteresume.tex');
if (isPrivate) {
  await compile(template, path('resume/Resume - Razeen Ahmad.pdf'));
  console.log('résumé ok → resume/Resume - Razeen Ahmad.pdf');
} else {
  const content: Content = JSON.parse(read('generated/content.json'));
  const pdfs = [
    { file: 'public/resume.pdf', body: template },
    ...content.resumes.versions.map((v) => ({ file: `public/resumes/${v.file}.pdf`, body: versionTex(content, v, template) })),
  ];
  const terms = loadPrivateTerms();
  const errors = [
    ...pdfs.flatMap((p) => checkPrivateText(`${read('resume/public.tex')}\n${p.body}`, PDF_EMAIL, terms).map((e) => `${p.file}: ${e}`)),
    ...missingFromResume(content, template).map((t) => `on the site but not in websiteresume.tex: "${t.slice(0, 70)}…"`),
  ];
  if (errors.length) {
    console.error(`Résumé checks failed:\n  ${errors.join('\n  ')}`);
    process.exit(1);
  }
  // Emptied first, so a version taken out of the content doesn't stay on the site.
  rmSync(path('public/resumes'), { recursive: true, force: true });
  mkdirSync(path('public/resumes'), { recursive: true });
  const pages = await Promise.all(pdfs.map((p) => compile(p.body, path(p.file))));
  const long = pdfs.filter((_, i) => pages[i] !== 1);
  if (long.length) {
    console.error(`Résumés over one page: ${long.map((p) => p.file).join(', ')}`);
    process.exit(1);
  }
  console.log(`résumés ok, one page each → ${pdfs.map((p) => p.file).join(', ')}`);
}
