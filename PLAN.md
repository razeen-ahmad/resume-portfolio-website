# Portfolio site: plan

## Thesis

The site is a product, and the product is me. It shows that I can ship an AI-native product that
serves its users (recruiters, hiring managers, engineers) and improves from how they use it. The
résumé content is what that product runs on.

**How it's built:** AI-first. Agents do most of the building; I make the decisions and write one
central piece by hand per slice, so I keep learning instead of handing off the thinking. The site
should show that with evidence (decisions, commits, the pieces I wrote), not claim it.

**Positioning:** the headline in `content/profile.yaml`: an engineer who takes AI into production on
business-critical systems at $800B/year scale, and brings teams along with it. Target widened
(2026-12-06) to AI and product engineering roles, described by the work (own systems end to end,
present and build, work directly with the people who use it) rather than titles. Forward-deployed
roles: undecided, not named. Long-term direction: technical/AI PM.

## Phases

| Phase | Scope | Done when |
|---|---|---|
| **v1: static + signal** ✅ live 2026-12-05 | Home, résumé page + PDF, contact, privacy, read-only MCP (timeline page dropped; revisit with real usage) | Live on the domain; MCP connects from Claude: done |
| **v2: ask** | First: project entries, eventually one for every résumé bullet: a full write-up for the flagship work, a short one (context, what I did, result) for the rest. Amazon agent work first. Razeen supplies the facts. The site itself becomes a project entry as each part ships, never ahead of it. Retrieval sits behind a switch: whole record in the prompt vs. RAG, compared by the eval set (accuracy, cost, latency), default set by the result. Then the chatbot: Jev picks an approved answer → LLM fallback that must cite claims → logs every question. MCP gains an `ask` tool | Every answer carries citations; monthly LLM spend capped |
| **v3: the loop** | Nightly job clusters missed questions and opens a PR with draft answers and content gaps; question analytics; public changelog | First PR from real traffic merged |
| **later** | Demo video or talk; posts as I write them | |

## Rules the system keeps

- AI never changes résumé content or approved answers without my approval (merging the PR is the approval).
- Posts are 100% written by me. They only enter the site through commits I make.
- Every fact enters `content/` as a claim that names its source. The chatbot and MCP cite those sources in
  their answers. Pages needn't show them (the résumé mirrors the PDF), but a timeline or project page would.
- No pay on the site. Location: only "Based in Austin, TX" (approved 2026-12-05), never a street or zip code.
- No Amazon-internal names, IDs, links or incident data. Everything is rewritten in public terms.

## Architecture (v1)

- **Astro** static site with MDX, deployed to **Cloudflare** (Workers static assets). Domain moves
  from Namecheap to Cloudflare DNS. Cost: $0/month plus the domain.
- **Content as data**, in `content/`, checked at build time:
  - `profile.yaml`: headline, summary, education, skills, links, the "outside work" line
  - `timeline.yaml`: chapter → role → project. A project has a summary, my part, outcomes as
    claims with sources, skills, and an optional case-study link
  - `posts/*.mdx`: empty for now; the nav link stays hidden until the first post exists
- **Pages:** `/`, `/resume` (HTML generated from the content files), `/contact`, `/privacy`,
  `/mcp` (how to connect, what the tools do)
- **Résumé PDF:** built from my LaTeX (`resume/websiteresume.tex`) with Tectonic. The website copy
  (`public.tex`) has the public email and no phone; my own copy (`private.tex`, never committed) has both.
  The website copy goes through the same private-data checks as the content.
- **MCP:** remote server at `/mcp` (Streamable HTTP) in the same Worker. Read-only tools over the
  same content, compiled to JSON at build time: `get_profile`, `get_project`,
  `find_experience` (ranked search), `get_resume`, `get_contact`. No LLM, no state.
- **Analytics:** Cloudflare Web Analytics (free, no cookies).

### Checks (decided by the agent, listed here)

- The build fails if a claim has no source, an id repeats, a date isn't a real YYYY or YYYY-MM, or
  content contains a phone number (with or without separators), a street address, an email other
  than the public one, or any term in `.private-terms` (internal names, zip code).
- `.private-terms` never enters git. Without it (or a `PRIVATE_TERMS` env var) the build refuses to run.
- Pushing is publishing (the repo is public): a pre-push hook (`.githooks/`, enabled with
  `git config core.hooksPath .githooks`) runs the content checks and scans every tracked file for
  private terms.
- MCP tool tests: every tool's output matches the content, and unknown IDs return clean errors.
- Résumé PDFs, LinkedIn exports and `.env` are in `.gitignore`.

## By hand

Skipped for v1 (Razeen's call, 2026-12-05). Case studies he writes later plug into the career data
through a project's `case_study` field.

Post-v1 fixes: Razeen wrote `rank()` in `src/lib/search.ts` (2026-12-06), the search behind
`find_experience` and later the chatbot. Spec: `test/search.test.ts`. Known limit: no synonyms
("Java" won't find a bullet that only says "JDK"); revisit with v2's question logs. v2's by-hand piece:
the design of question-to-approved-answer matching (what to precompute, model, cutoff, no-match path).

## Open items

- [x] MCP test (2026-12-06, 11 questions against an AI-engineer posting): answers accurate and sourced, "no record" handled correctly, years counted honestly. Two small inferences beyond the record. Main finding: content gaps (the agent work is two one-liners), not plumbing
- [x] Public résumé PDF approved 2026-12-06: stress-test bullet added, per-role years kept under Earlier
      Experience, header shows the site and LinkedIn. The build fails if a site bullet is missing from the .tex
- [ ] Chapter summaries (Razeen's, whenever he wants)
- [ ] v2 step 0: the eval (`evals/`, built 2026-12-06). Razeen approves the cases, then a baseline run before
      any project entries, then judge calibration: he labels 10 answers and revises the judge prompt until it agrees
- [ ] v2 step 1: project entries for each major bullet, with Razeen supplying the facts. Order: the Amazon agent work
      (meta-agent, investigation agent), then the other flagship bullets, then short entries for the rest. Per project:
      1. Razeen gives the facts in his own words first; the agent asks for what's missing (context, what he did, results,
         skills) and flags anything Amazon-internal (names, IDs, incident data) to reword in public terms.
      2. The agent drafts the entry in the `Project` shape (`stress-testing` in `content/timeline.yaml` is the model),
         including the skills it shows in use; Razeen approves the wording and the skills. Facts he has given already wait in `.private/pending-facts.md`.
      3. One commit: the entry, the eval cases it changes (their "Record gap" comments in `evals/cases.yaml` and
         `.private/evals/cases.yaml` say which), and the fact struck from `pending-facts.md`.
      4. Measure before deploying: `npm run preview`, then `npm run eval -- --mcp-url http://localhost:8787/mcp --only <cases>`,
         compared with the baseline run.
      By-hand piece for this step: Razeen writes one entry himself end to end (the meta-agent is the natural one)
- [x] Chatbot v0 (live 2026-12-07): `/ask` → `POST /api/chat`. A proxy for the MCP: kill switch
      (`CHAT_ENABLED`), Turnstile on every question, a total budget (`CHAT_BUDGET_USD` = $1.50 until Razeen raises it;
      each question reserves its worst case first), Jev's topic check (`src/lib/gate.ts`, fails open to Claude), then
      Claude with the MCP's five tools, instructions and output: Sonnet 5.5 since 2026-12-07 (Razeen's call). On the same
      9 eval cases Sonnet passed 23/27 against Haiku's 6/27, job postings 19/21 against 0/21, at about 15x the cost per
      answer. The $1.50 cap stays: each Sonnet question reserves about $0.77 worst case, so one question runs at a time
      and the chat pauses after about $0.73 of real spend. No question text stored. "Ask" is in the nav
      (Razeen, 2026-12-07: linked right away). The privacy page says what goes to TypeSafe AI, Anthropic and Turnstile,
      checked line by line against the code and their terms (2026-12-07). Razeen chose to launch with Jev and disclose
      that TypeSafe's terms give no retention period. Rule: the privacy page changes before the chat sends or keeps anything new.
      Next slice: per-visitor limits (deferred 2026-12-07). Follow-ups: ask TypeSafe in writing about retention and
      marketing use; an eval backend that asks the chatbot itself, so the `chatbot_only` rules can grade it
- [ ] Citations (agreed 2026-12-06, not built): every claim gets a stable id and the URL of the page section that
      shows it, alongside its `source` (where it came from). MCP results and chatbot answers link each fact; the
      chatbot cites by id and code rejects an id that doesn't exist. Project points need project pages first
- [ ] Chatbot job-fit verdict (decided 2026-12-06, option B, not built): the chatbot marks each of the posting's main
      requirements on record, closest only, or not on record, citing claim ids; code writes the opening line from those
      statuses ("On record: … Not on record: …"), so no fit rating or suggested other role can appear. Eval: `chatbot_only` rules
- [x] Durations computed in code (2026-12-06), so no answer counts months: `src/lib/dates.ts`, per request in the Worker.
      Months count inclusively (Aug to Dec 2023 is 5), and a total counts each month once, so a promotion month isn't
      counted twice (3 years 5 months full-time as of Dec 2026, one less than the roles added up). Every dated role and
      employer carries its duration (Amazon payments: 3 years); get_resume and get_profile carry the full-time total
      "as of" the current month. Each role is typed full-time or internship (Razeen, 2026-12-06: the early roles were
      internship-type positions); the total counts the full-time ones, the build fails if one lacks month dates, and the
      2020 to 2022 block gets no durations. The eval's judge sees the same computed durations.
      years-of-experience: 0/3 before, 1/3 with durations, 2/3 with types; the miss estimates the internships' length
- [x] Skills show where they're used (2026-12-07, Razeen's sketch): bullets and projects tag the listed skills they
      show in use, and the MCP serves each skill with those bullets (linked to their résumé section) and projects. An
      empty list means nothing on the site shows it yet. Tags are backend only; pages are unchanged. The first tags are
      the skills each bullet names (approved); they grow with each project entry. 20 listed skills have none yet
- [ ] Search returns closest entries when nothing matches ("no direct match for X; closest: …"), through topic tags
      Razeen controls (each a true relationship) plus embeddings: hybrid search. Design starts from his sketch; this is his by-hand piece for the data layer
- [ ] v3: where the nightly job runs (GitHub Actions, Cloudflare cron, or this machine), and keeping visitor questions out of PRs on a public repo
