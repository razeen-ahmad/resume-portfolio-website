// Builds the résumé PDF from resume/*.tex with Tectonic (brew install tectonic).
//   node scripts/build-resume.ts           → public/resume.pdf, the website copy (public.tex)
//   node scripts/build-resume.ts --private → resume/Razeen Ahmad Resume.pdf, your copy (private.tex)
// The website copy is checked for private data first, with the same checks as the site content.
import { readFileSync, existsSync, mkdtempSync, copyFileSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkPrivateText } from '../src/lib/checks.ts';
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
  const { profile } = JSON.parse(readFileSync(path('generated/content.json'), 'utf8'));
  const source = ['public.tex', 'websiteresume.tex'].map((f) => readFileSync(path(`resume/${f}`), 'utf8')).join('\n');
  const errors = checkPrivateText(source, profile.contact.email, loadPrivateTerms());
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
