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
- No pay on the site. Location: only "Based in Austin, TX; open to remote or relocation" (approved
  2026-12-05), never a street or zip code.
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
- [ ] v2 step 1: project entries for each major bullet, with Razeen supplying the facts
- [ ] v3: where the nightly job runs (GitHub Actions, Cloudflare cron, or this machine), and keeping visitor questions out of PRs on a public repo
