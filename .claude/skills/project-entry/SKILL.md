---
name: project-entry
description: Turn Razeen's work projects into project entries on the site's timeline. From a folder of work documents, his own write-up, or both, it drafts each entry, interviews him for what the documents don't say, has an independent reviewer check every line, and once he approves the wording, publishes the entries with their eval cases and runs the eval. Use when he has a work project to add, or asks for project entries to be drafted, reviewed or published.
---

# Project entries

A project entry is one `Project` in `content/timeline.yaml` (shape in `src/lib/schema.ts`; `stress-testing` is the model).
It sits under a role, usually expands one résumé bullet (`resume_line`), and every sentence is a claim Razeen approves.
CLAUDE.md's rules apply throughout: never add or change a claim without his approval, nothing Amazon-internal, no pay or phone.

Ask for nothing the record or the sources already answer. Use plain lists in chat, never wide tables.

## 1. Gather

- Input: a folder of work documents, his own write-up, or both. Ask which if he hasn't said.
- Read only the folder he names. Never open files that are plainly personal (offer letters, pay, health, tax).
- Convert each document to text in `.private/sources/<batch>/` (gitignored), so later sessions and the reviewer can read
  it: `textutil -convert txt -output <out>.txt <file>` for .docx, .doc, .rtf and .pages exports; `pdftotext` for PDFs.
  Ask what any video, image or slide deck is before relying on it.
- Read the record: the role and its highlights in `content/timeline.yaml`, existing projects, `content/profile.yaml`
  (skills list), `.private/pending-facts.md`, and the "Record gap" comments in `evals/cases.yaml` and `.private/evals/cases.yaml`.

## 2. Map

- One entry per project. Match each to its résumé bullet (`resume_line`, a highlight id in the same role). An entry with
  no bullet names its role in a comment line, `# role: <role-id>`.
- Projects on the same system share a `system` id (look at existing entries first).
- List anywhere a source disagrees with the live record or the résumé, which pending facts a source answers, and
  candidate projects the sources show that have no entry. These go to Razeen in step 4, not into the drafts.

## 3. First draft

One file per entry: `.private/drafts/<project-id>.yaml`, a YAML list holding one `Project`. Header comments, in order:

```
# DRAFT, not approved.            (becomes "APPROVED <date>" when he approves the wording)
# role: <role-id>                 (only when there is no resume_line)
# From: <source documents and sections>
# Eval cases it would change: <case ids from the Record gap comments>
# Razeen:
#  - <date>: <each answer or decision he gave, in brief>
# OPEN QUESTIONS:
#  - <what the sources don't answer>
```

- No `period`: a project shows its role's dates.
- Ids: kebab-case, and every point's id starts with its project's id (`rules-engine-batching`); the content checks
  reject any other. Ids become page anchors and never change once public, so show him the full list before publishing.
- Every claim is `source: razeen`. Its text comes from a source document or from his words, never from inference. If a
  sentence rests on your inference, say so in a comment above it and ask him in step 4.
- `skills`: use names from the profile's skills list where one fits.
- Keep `.private/drafts/README.md` current: an index of drafts and their state, and the batch's discrepancies, rules and
  publish to-dos.

## 4. Interview

One message, numbered questions grouped by entry. He answers whichever he can; an entry with a gap just says less.
Ask only what the sources don't answer:

- **Before and why:** what was it like before, and why did it matter (scale, risk, who was affected)?
- **His part:** what he did himself, and what the team or others did (co-built? led?).
- **Trade-offs:** what the design gave up, and how he handled the cost.
- **Rollout:** how it reached production safely: feature flags, metrics, bake time, failure paths tested, rollback or
  remediation plan.
- **Built to last:** what the design lets the team do next without changing its core.
- **Results:** what each number enabled, how it was measured, and what any metric term means.
- **Record:** each discrepancy from step 2, and each internal number: keep or drop?

Record every answer in the draft's header with the date, then rewrite (step 5). His answers are the best material: most of
what makes an entry strong comes from him, not the documents.

## 5. Writing rules

From his line-by-line reviews of the first entries (2026-12-17). Apply them to every entry:

1. **Why it mattered:** the scale and the risk, not only what was built. The service handles about $800B a year.
2. **Trade-offs:** name what was given up and how it was handled.
3. **Systems thinking:** abstractions, extensibility, what the design lets the team do next.
4. **Practices by name:** for example feature flags, metrics, bake time, failure paths tested, a pre-reviewed
   remediation plan, code review with proof, least-privilege access.
5. **Readable by an outsider:** explain jargon in a few words ("a runbook, the step-by-step guide on-call follows when an
   alarm fires"); give each metric what it enabled, not only its number; no sentence that only an insider can decode.
6. **The press-release rule:** say only what the company would say in a press release, in generic terms, and only as
   specific as needed to show his impact and contribution.
   - Never: internal system, tool or team names (use public terms: "the company's managed rules platform"), ticket,
     change or incident IDs, people's names or aliases, bank, client or partner names, exact incident amounts or counts
     beyond the résumé, internal scores, the weaknesses or gaps found, internal launch status.
   - Public AWS and open-source names are fine (AppConfig, Amazon Ion, EventBridge, Kiro).
   - Say what was checked or built, not what was missing.

Style: short sentences. The context is first person; points start with a verb or "I". "We" where the team did it.
Never claim more than the source: "co-built" stays co-built, "validated in a test stage" is not "launched".

When he states a new rule in review, apply it to every entry in the batch and add it here (tell him you did).

## 6. Check

`npm run check-drafts` (read-only: each draft is checked under its role in an in-memory copy of the timeline, with the
same checks as `npm run content`, then all together). Fix every error before he sees a draft.

## 7. Independent review

1. Ask him in one line what he expects the review to find. Wait for the answer.
2. Start a fresh `general-purpose` agent (not a fork: it must not see your reasoning). Its prompt: the text of
   `reviewer.md` in this folder, followed by the paths of the drafts, the sources folder, `content/timeline.yaml`
   and `.private/pending-facts.md`.
3. Show its findings as a numbered list. For each: the entry, the draft's sentence in quotes, and the problem in plain
   words, quoting the source when the finding rests on it. A finding he can't place, he can't label. Ask him to label each `real`, `not real`, `question` or `noise`, and compare them
   with his prediction. Never label them yourself. Fix the `real` ones; explain the `question` ones.
4. Log a `prediction` line and a `labels` line in `/Users/razeenahmad/projects/ai-native/GROWTH-LOG.md`, in its format.

## 8. Wording approval

- Show one or two entries in chat as numbered lines (context, then each point, then skills), plus what was cut and why.
- He replies by line number: ok, a change, or cut. Apply his changes, carry the lesson to the other entries (step 5),
  and show only the changed lines next time.
- When he approves an entry, mark its header `APPROVED <date>`. Nothing reaches `content/` until he does.

## 9. Publish (only when he says so)

Before any npm command, ask whether another session is working in this folder.

1. Move each approved entry into its role's `projects:` in `content/timeline.yaml`. Drop the draft's header comments;
   keep a one-line comment only where a reader of the file needs it.
2. Strike the facts it answers from `.private/pending-facts.md`.
3. Eval cases: for each case its header names, draft the change to the case and its "Record gap" comment in
   `evals/cases.yaml` or `.private/evals/cases.yaml`. Then read every other case in both files against the new entries:
   a rule that says something isn't on record, or limits what may be credited, can now fail a fair answer (2026-12-21:
   llm-evals, rag and fit-notion, which no header named). Draft new cases for entries no case covers. Show them all to
   him; change nothing until he approves each one.
4. Run `npm test` and `npx astro check`. Some tests pin the content's size (the block count, skill counts) and need the
   new numbers, but read every failure first: a budget or size test can be a real finding (2026-12-21: the chat's cost
   estimate allowed 4 KB for an answer format that had grown to 5.8 KB). Then
   `npm run eval -- --chat --reps 3` (it runs this checkout's tools, so no preview is needed), with `--only <cases>` for one or two entries and
   the full suite for a batch, since new content changes every answer. Compare with the baseline run in `evals/results/`
   (ask which run if it isn't clear) and report what changed, case by case.
5. When he says commit: one commit per entry (the entry, its eval cases, its struck facts). When entries share eval cases
   or pinned tests, one commit for the batch, and a separate one for any code fix the tests turned up.
6. Move the draft to `.private/drafts/published/`.
7. Stop. Deploying (`npm run deploy`) is his call.
