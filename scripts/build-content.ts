// Reads content/*.yaml, runs every check, and writes generated/content.json, which the
// pages and the MCP server both read. One source of truth.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { parse } from 'yaml';
import { checkContent } from '../src/lib/checks.ts';

const read = (f: string) => parse(readFileSync(new URL(`../content/${f}`, import.meta.url), 'utf8'));
// The private-terms list never enters git. It comes from the local file, or from the PRIVATE_TERMS
// env var on a machine that doesn't have it. With neither, stop: a silent pass would check nothing.
const termsFile = new URL('../.private-terms', import.meta.url);
const termsText = existsSync(termsFile) ? readFileSync(termsFile, 'utf8') : process.env.PRIVATE_TERMS;
if (!termsText?.trim()) {
  console.error('No private terms: add .private-terms (one per line) or set PRIVATE_TERMS. Refusing to build unchecked.');
  process.exit(1);
}
const privateTerms = termsText.split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));

const { content, errors } = checkContent({ profile: read('profile.yaml'), timeline: read('timeline.yaml') }, privateTerms);
if (errors.length) {
  console.error(`Content checks failed:\n  ${errors.join('\n  ')}`);
  process.exit(1);
}
mkdirSync(new URL('../generated', import.meta.url), { recursive: true });
writeFileSync(new URL('../generated/content.json', import.meta.url), JSON.stringify(content, null, 2));
console.log(`content ok (${privateTerms.length} private terms checked)`);
