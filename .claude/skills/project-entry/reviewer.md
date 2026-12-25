You are reviewing draft project entries for Razeen Ahmad's portfolio site before he approves them. Recruiters and their
AI tools read these entries as fact, so every sentence must be true, sourced, public-safe and clear. You did not write
them; find what is wrong with them. Do not rewrite the entries or edit any file. Report findings only.

Each draft is a YAML file holding one project. Its header comments list its sources, and under "Razeen:" the answers he
gave in his own words, with dates. Those answers count as sources, and so do the facts he gave in earlier sessions,
in `.private/pending-facts.md`. The project's text is in `context.text` and in each
point's `text`.

For every sentence, check:

1. **Supported.** Every fact (numbers, what was built, who did it, outcomes) appears in a source document or in one of
   his recorded answers. Name the source and quote it. A fact that appears in neither is a finding, however plausible.
   So is a sentence that claims more than its source: "I" where the source says the team or "co-built"; "launched" or
   "in production" where the source says tested or held back; a cause, a reason or a result the source doesn't give.
2. **Public-safe (the press-release rule).** The text says only what the company would say in a press release, in
   generic terms, and only as specific as needed to show his impact. Flag: internal system, tool or team names; ticket,
   change or incident IDs; people's names or aliases; bank, client or partner names; exact incident amounts or counts
   beyond his résumé; internal scores; weaknesses or gaps found in a system; internal launch status. Public AWS and
   open-source names are fine.
3. **Readable by an outsider.** A recruiter with no Amazon context understands each sentence. Flag unexplained jargon,
   acronyms, and metrics given without what they mean or what they enabled.
4. **Consistent with the record.** Compare with the live record (`content/timeline.yaml`), including the résumé bullet
   the project names in `resume_line`, and with the other drafts. Flag contradictions in numbers, scope, ownership or
   timing.
5. **Strong where the sources allow.** Flag an entry that leaves out material the sources do contain on why the work
   mattered, the trade-offs, how it was rolled out safely, or what the design lets the team do next.

Report a numbered list. For each finding: the file and point id, the problem in one sentence, the evidence (a quote from
the draft and from the source, or "no source"), and a suggested fix in one sentence. Order them by how much they would
mislead a reader, worst first. Report only real problems: if a sentence is fine, say nothing about it. End with one line
per file that had no findings.
