// Builds the résumé PDF from resume/*.tex with Tectonic (brew install tectonic).
//   node scripts/build-resume.ts           → public/resume.pdf, the website copy (public.tex)
//   node scripts/build-resume.ts --private → resume/Razeen Ahmad Resume.pdf, your copy (private.tex)
// The website copy is checked first: no private data (the same checks as the site content), and
// every bullet on the site must also be in the PDF.
import { readFileSync, existsSync, mkdtempSync, copyFileSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkPrivateText, missingFromResume } from '../src/lib/checks.ts';
import { loadPrivateTerms } from './private-terms.ts';

const path = (p: string) => fileURLToPath(new URL(`../${p}`, import.meta.url));
const isPrivate = process.argv.includes('--private');
const entry = isPrivate ? 'private.tex' : 'public.tex';
const out = isPrivate ? path('resume/Razeen Ahmad Resume.pdf') : path('public/resume.pdf');

for (const f of [entry, 'websiteresume.tex']) {
  if (!existsSync(path(`resume/${f}`))) {
    console.error(`Missing resume/${f}. The résumé PDF can't be built without it.`);
    process.exit(1);
  }
}

if (!isPrivate) {
  const content = JSON.parse(readFileSync(path('generated/content.json'), 'utf8'));
  const body = readFileSync(path('resume/websiteresume.tex'), 'utf8');
  const source = readFileSync(path('resume/public.tex'), 'utf8') + '\n' + body;
  const errors = [
    ...checkPrivateText(source, content.profile.contact.email, loadPrivateTerms()),
    ...missingFromResume(content, body).map((t) => `on the site but not in websiteresume.tex: "${t.slice(0, 70)}…"`),
  ];
  if (errors.length) {
    console.error(`Résumé checks failed:\n  ${errors.join('\n  ')}`);
    process.exit(1);
  }
}

const dir = mkdtempSync(join(tmpdir(), 'resume-'));
try {
  execFileSync('tectonic', ['-X', 'compile', entry, '--outdir', dir], { cwd: path('resume'), stdio: ['ignore', 'ignore', 'pipe'] });
  copyFileSync(join(dir, entry.replace('.tex', '.pdf')), out);
} finally {
  rmSync(dir, { recursive: true, force: true });
}
console.log(`résumé ok → ${out.replace(path(''), '')}`);
