# Portfolio site

See PLAN.md for the thesis, phases and open items.

## Rules
- Every fact lives in `content/*.yaml` as a claim with a `source` (resume, linkedin, razeen). Pages and
  the MCP server read only `generated/content.json`, built from those files. Never hard-code a fact in a page.
- Never add or change a claim without Razeen's approval. Never write chapter summaries or posts: those are his.
- No Amazon-internal names, IDs or incident data, and no phone or pay. Location: only "Based in Austin, TX"
  (approved 2026-12-05), never a street or zip code. `npm run content`
  enforces this, using the uncommitted `.private-terms` list.
- The press-release rule (Razeen, 2026-12-17): a claim says only what the company would say in a press release, in
  generic terms, and only as specific as needed to show his impact. Project entries go through the `project-entry`
  skill (`.claude/skills/project-entry/`), which holds the writing rules.
- Résumé PDFs and LinkedIn exports stay out of git.

## Code structure
- Shared logic and shared text live in small modules in `src/lib/`, one job each. Every consumer (pages,
  the MCP server, build scripts, later the chatbot and the nightly job) imports from them. Never copy logic
  or text between consumers: if a second place needs it, extract it into a module first.
- Today: `config.ts` (the site's URL and its code's, on GitHub), `content.ts` (the built content), `lookups.ts` (lookups over it; never loads the
  built file, so the content checks can use it), `dates.ts` (display and durations), `skills.ts` (each listed skill
  and where it's used), `search.ts` (find_experience), `evidence.ts` (match_requirements: every citable fact by its words and tags, BM25-ranked, each requirement searched in its parts and the assistant's rewordings, the rankings fused; built to scale, see its header), `same-terms.ts` (words a posting uses for what the site says another way, such as CI/CD for a deployment pipeline; Razeen approves each entry), `on-record.ts` (whether the site shows a term, for the notes' claims that it doesn't), `tools.ts` (MCP tool text and server instructions, for the server, the /mcp
  page and the chat), `tool-results.ts` (what each tool returns, as plain data, for the MCP and the chat), `schema.ts`
  and `checks.ts` (content rules), `providers.ts` (all the site needs to know about each model provider: its key, models and prices, privacy links, any instructions only its models need, and how to make one call; the model in use is `MODEL` in `chat-config.ts`), `cost.ts` (cost math, for the eval and the chat), `blocks.ts` (every
  citable block: its id, text and link; ids are written in the content files and never change once public).
- The chat (`/ask` → `POST /api/chat`, handled by `src/worker/chat.ts`): `chat-config.ts` (its wording, limits and
  model caps), `chat-request.ts` (what a request may hold), `turnstile.ts` (bot check), `budget.ts` (the spending
  cap's rules; the ledger itself is the `ChatBudget` Durable Object in `src/worker/budget.ts`), `gate.ts` (Jev's topic
  check, which sorts each message into a kind: career, job posting, this site, a request of Razeen, a greeting,
  thanks or off-topic; Razeen refines its wording and threshold), `routing.ts` (what each kind gets: a fixed reply, or Claude and, if it declines a request, the contact line; for the Worker and the eval), `assistant.ts` (Claude with the MCP's tools), `cited-answer.ts` (checks every quote, the lead and the follow-ups, and lays out the answer: the three groups for a job posting, a straight answer otherwise), `follow-ups.ts` (Jev's check on the questions shown under an answer, run before it's sent; for the Worker and the eval), `numbers.ts` (amounts and percents, for the eval's and the lead's checks), `plain-text.ts` (strips any markdown from its answers), `progress.ts` (how fast the page's progress bar fills, from the eval's answer times, and the bar and the faint lines under it drawn as blocks), `wait.ts` (what the page says while an answer is written: a phrase for each lookup, and which phrase shows next), `chat-stream.ts` (Claude's reply streams each lookup, then the answer). Never log or store a
  question's text.
- The résumé download (`/resume` → `POST /api/resume`, handled by `src/worker/resume.ts`): `content/resumes.yaml` (the ready-made
  versions, one per kind of role, and the lines only they use), `resume-tex.ts` (sets a version in the LaTeX template),
  `resume-pick.ts` (Claude matches a pasted posting to a version, by id only), `resume-config.ts` (its wording and limits), `handoff.ts` (carries a pasted posting from the résumé page to the chat, once, in that tab's storage),
  `turnstile-widget.ts` (the bot check in the browser, for this page and /ask), `src/worker/guard.ts` (the request and budget
  checks it shares with the chat). It spends from the chat's budget and pauses with it. Never log or store a posting.
- Modules take their inputs as arguments (such as the content), so they compose and can be tested alone.
- Create a module when its code exists, not ahead of it (scripted answers and the question log come in v2).
- `evals/`: the eval. `cases.yaml` is Razeen's (job-fit cases live in `.private/evals/`); never change a case or
  the judge's rules without his approval. Modules: `cases`, `checks`, `answer` (API), `claude-code` (subscription), `codex` (the ChatGPT subscription, for OpenAI's models), `as-chat` (asks as the site's chat on the model's subscription, for `--chat` and the local preview), `local-mcp` (serves it this checkout's tools: `--chat` needs no preview running), `judge`,
  `report`, run by `run.ts` (prices in `src/lib/cost.ts`), and `compare` (which of two runs' answers is better), run by `run-compare.ts`. Results stay local in `evals/results/`.

## Commands (Node 22: `nvm use`)
- `npm run dev`: site at localhost:4321 (no /mcp)
- `npm run preview`: the real Worker, site, /mcp and the chat, at localhost:8787. It swaps in Cloudflare's always-pass
  Turnstile test keys, since the real site key works only on razeenahmad.com. The chat's API keys come from
  `.dev.vars` (gitignored; Razeen's to fill, never read it); without them the chat answers with an error and spends nothing
- `npm run preview:subscription`: the same at localhost:8787, but the chat answers on Razeen's Claude subscription
  (through Claude Code, with the chat's instructions, format, model, effort and output cap) instead of the API. Use it to
  test the chat end to end without spending API credits; the chat's lookup limits and prompt caching run only on the API
- `npm test`: content checks, MCP, chat and eval unit tests (no API calls)
- `npm run eval`: asks Claude each eval question with the live MCP attached, grades the answers, writes
  `evals/results/<run>/report.md` and `review.md`. Runs on Razeen's Claude subscription through headless Claude
  Code and stops before it would bill extra usage; `--backend api` bills the API instead. `--only`, `--reps`, `--model`, `--mcp-url http://localhost:8787/mcp` (your local content via `npm run preview`,
  before deploying). Cases' `chatbot_only` rules wait for the v2 chatbot; only `judge` rules grade the MCP
- `npm run eval:compare -- <earlier run> <later run>`: judges two runs' saved job-posting answers side by side, blind and in both
  orders, on the subscription. The pass rate counts mistakes; this says which answer is better. Read both
- `npx astro check`: types
- `npm run check-drafts`: checks the project drafts in `.private/drafts/` with the content checks, without touching `content/`
- `npm run resume`: website PDFs → `public/resume.pdf` and `public/resumes/<version>.pdf`, each held to one page (needs
  `brew install tectonic`); `npm run resume:private`:
  your own copy with phone, in `resume/`. `npm run build` includes the website PDFs, and fails if a block's link has no anchor on its page.
