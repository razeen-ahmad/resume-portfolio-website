// Loads eval cases from YAML. A case file has an optional preamble, rules that apply to every case
// (`always`) and the cases. Several files merge: the public one, then the local job-fit one.
// `judge` rules grade every answer. `chatbot_only` rules are about presentation (order, format, verdicts,
// the closest experience) and will grade only the v2 chatbot: the MCP is data only, so the recruiter's AI
// isn't held to them.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'yaml';
import { z } from 'zod';
import { LAYOUTS, type Layout } from '../src/lib/cited-answer.ts';

const Forbidden = z.object({ pattern: z.string(), why: z.string() }).strict();
const Rules = z.array(z.string()).default([]);
const Always = z.object({ must_not_match: z.array(Forbidden).default([]), judge: Rules, chatbot_only: Rules }).strict();
const CaseSpec = z
  .object({
    id: z.string().regex(/^[a-z0-9-]+$/),
    question: z.string(),
    posting: z.string().optional(),
    layout: z.enum(LAYOUTS).optional(),
    must_match: z.array(z.string()).default([]),
    must_not_match: z.array(Forbidden).default([]),
    judge: Rules,
    chatbot_only: Rules,
  })
  .strict();
const CaseFile = z
  .object({ preamble: z.string().optional(), always: Always.default({ must_not_match: [], judge: [], chatbot_only: [] }), cases: z.array(CaseSpec) })
  .strict();

export type Forbidden = z.infer<typeof Forbidden>;

/** A case ready to run: the exact prompt sent, and every rule that applies to it. */
export interface EvalCase {
  id: string;
  source: string;
  question: string;
  prompt: string;
  mustMatch: string[];
  mustNotMatch: Forbidden[];
  judge: string[];
  /** Presentation rules for the chat, graded with --chat. */
  chatbotOnly: string[];
  /** The layout the chat should pick (cited-answer.ts): "fit" for a posting, "answer" otherwise, unless the case says. */
  layout: Layout;
}

/** Turns parsed case files into runnable cases. `always` rules of earlier files apply to later files too. */
export function resolveCases(files: { name: string; data: unknown; readPosting?: (file: string) => string }[]): EvalCase[] {
  let preamble = '';
  const always = { must_not_match: [] as Forbidden[], judge: [] as string[], chatbot_only: [] as string[] };
  const out: EvalCase[] = [];
  for (const file of files) {
    const f = CaseFile.parse(file.data);
    preamble = f.preamble ?? preamble;
    always.must_not_match.push(...f.always.must_not_match);
    always.judge.push(...f.always.judge);
    always.chatbot_only.push(...f.always.chatbot_only);
    for (const c of f.cases) {
      if (out.some((o) => o.id === c.id)) throw new Error(`duplicate case id: ${c.id}`);
      for (const p of [...c.must_match, ...c.must_not_match.map((r) => r.pattern), ...always.must_not_match.map((r) => r.pattern)]) new RegExp(p, 'i');
      let question = c.question;
      if (c.posting) {
        if (!file.readPosting) throw new Error(`${c.id}: posting given but no way to read it`);
        question = `Here is a job posting:\n\n<posting>\n${file.readPosting(c.posting).trim()}\n</posting>\n\n${c.question}`;
      }
      out.push({
        id: c.id,
        source: file.name,
        question,
        prompt: preamble ? `${preamble}\n\n${question}` : question,
        mustMatch: c.must_match,
        mustNotMatch: [...always.must_not_match, ...c.must_not_match],
        judge: [...always.judge, ...c.judge],
        chatbotOnly: [...always.chatbot_only, ...c.chatbot_only],
        layout: c.layout ?? (c.posting ? 'fit' : 'answer'),
      });
    }
  }
  return out;
}

/** Reads case files from disk. Postings resolve against `postingsDir`. */
export function loadCases(paths: string[], postingsDir: string): EvalCase[] {
  return resolveCases(
    paths.map((path) => ({
      name: path,
      data: parse(readFileSync(path, 'utf8')),
      readPosting: (file: string) => readFileSync(join(postingsDir, file), 'utf8'),
    })),
  );
}
