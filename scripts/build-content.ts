// Reads content/*.yaml, runs every check, and writes generated/content.json, which the
// pages and the MCP server both read. One source of truth.
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { parse } from 'yaml';
import { checkContent } from '../src/lib/checks.ts';
import { loadPrivateTerms } from './private-terms.ts';

const read = (f: string) => parse(readFileSync(new URL(`../content/${f}`, import.meta.url), 'utf8'));
const privateTerms = loadPrivateTerms();

const { content, errors } = checkContent({ profile: read('profile.yaml'), timeline: read('timeline.yaml'), resumes: read('resumes.yaml') }, privateTerms);
if (errors.length) {
  console.error(`Content checks failed:\n  ${errors.join('\n  ')}`);
  process.exit(1);
}
mkdirSync(new URL('../generated', import.meta.url), { recursive: true });
// Written only when it changed: a running preview reloads on any write, which cut off the answers in flight when the
// eval rebuilt unchanged content at its start (2026-12-21).
const out = new URL('../generated/content.json', import.meta.url);
const json = JSON.stringify(content, null, 2);
if (!existsSync(out) || readFileSync(out, 'utf8') !== json) writeFileSync(out, json);
console.log(`content ok (${privateTerms.length} private terms checked)`);
