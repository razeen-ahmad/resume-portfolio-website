# Portfolio site: plan

## Thesis

The site is a product, and the product is me. It shows that I can ship an AI-native product that
serves its users (recruiters, hiring managers, engineers) and improves from how they use it. The
résumé content is what that product runs on.

**How it's built:** AI-first. Agents do most of the building; I make the decisions and write one
central piece by hand per slice, so I keep learning instead of handing off the thinking. The site
should show that with evidence (decisions, commits, the pieces I wrote), not claim it.

**Positioning:** the headline in `content/profile.yaml`: a software engineer at Amazon taking AI into production on
payment systems that process $800B a year, interested in product engineering roles that connect product strategy with
technical execution. Target narrowed (2026-12-28) from AI and product engineering roles to product engineering, with
AI as the credential and the way he builds. The homepage paragraph gives his view on AI. Forward-deployed
roles: undecided, not named. Long-term direction: technical/AI PM.

## Phases

| Phase | Scope | Done when |
|---|---|---|
| **v1: static + signal** ✅ live 2026-12-05 | Home, résumé page + PDF, contact, privacy, read-only MCP (timeline page dropped; revisit with real usage) | Live on the domain; MCP connects from Claude: done |
| **v2: ask** | First: project entries, eventually one for every résumé bullet: a full write-up for the flagship work, a short one (context, what I did, result) for the rest. Amazon agent work first. Razeen supplies the facts. The site itself becomes a project entry as each part ships, never ahead of it. Retrieval goes through the MCP, for the chat too (2026-12-10: no switch around it); RAG behind find_experience is next after the project write-ups, with evals (accuracy, cost, latency) to check whether it helps (Razeen, 2026-12-29). Then the chatbot: Jev picks an approved answer → LLM fallback that must cite claims → logs every question. MCP gains an `ask` tool | Every answer carries citations; monthly LLM spend capped |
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
      Since 2026-12-17 this process is the `project-entry` skill (`.claude/skills/project-entry/`), so any new work
      project can go through it: documents or his write-up in, drafts in `.private/drafts/`, an interview, an independent
      review, his approval line by line, then publish and the eval. First batch: 9 Amazon entries, live
      since 2026-12-24 with the new search (match_requirements).
      By-hand piece for this step: skipped (Razeen, 2026-12-14). He chose to automate entry drafting as a skill instead
- [ ] v2 step 1b: project pages (Razeen, 2026-12-21, after a mockup in `.private/mockups/project-pages.html`; this reverses
      "no project pages yet" of 2026-12-07). A `/projects` index and one page per project at `/projects/<id>`, so projects
      not on the résumé, and later his posts, have a page to link to. Each page: impact first, as its own sentence (a new
      `impact` claim he approves, carrying the key measured result), then why (the context), then the sections; a section
      with more than 3 points folds to its first point (Razeen). No strip of figures: it repeated the impact line. At the
      bottom, the other projects on the same system; a diagram only where he approves one. The index is ordered by role,
      with a toggle on the page to group it by system. Point ids stay the anchors: a chat citation opens its section and
      marks the point. Content he approves while it's built: each impact sentence, the
      system names, the index's intro line, a one-line summary for the resilience audit, each diagram.
- [ ] Résumés by kind of role (Razeen, 2026-12-25; live 2026-12-28): AI engineering, platform and
      reliability, product engineering. Download PDF gives the standard résumé at once; under it, in a box that's always open (2026-12-28), a visitor can paste a
      posting and Claude picks the closest version (about a cent); the page never names or mentions the versions. The PDFs are built with the site, so nothing is written
      live and the free plan is enough. Rules: one page; education, both Amazon roles and AT&T always stay; every line
      approved ahead of time, business impact first, one line per story.
      - Product engineering is the standard résumé, and the site's résumé page mirrors it (Razeen, 2026-12-28). Depth
        goes on the project pages, not a longer master résumé. The PDFs carry his Gmail; the site keeps hello@.
        All three versions use the same bullets in different orders; a PDF's skills are three lines, the site keeps five groups.
        A posting gets the version that fits it best, and the standard one when none does (45 saved postings: Sonnet and Haiku
        agreed on 42; Sonnet kept, 0.8 cents each).
      - Chat eval with the new bullets (2026-12-28): 66/72 public, 13/21 job fit; 3 of those 8 misses are rules this site's own
        entry made stale (updated the same day).
      - Dropped before launch (Razeen, 2026-12-27): asking "What are you hiring for?" first, with a button for each
        version. It put a question in front of a recruiter who only wants the PDF, and the versions are too alike to
        choose between (AI and platform are the same bullets in another order). Worth another look when they differ more.
      - Tried first: a new PDF for each posting. With one line per story everything fits on the page, so seven postings
        shared 13 of 15 lines and only the order changed. It would also need Workers Paid ($5/month) to run LaTeX. Worth
        another look when two postings for the same kind of role would get different lines. The code and a finance
        version are kept in `.private/per-posting-resume/`.
      - The match (2026-12-25): seven postings and six edge cases, three times each. Sonnet 5.5 at low effort gave the same
        answer every time, all sensible; Haiku 5.5 differed on one, calling an "Enterprise AI" role product engineering.
      - Live check (2026-12-28): one posting on the site got the AI version in 4.1 s and its answer in 45 s for 16.3 cents.
        Closest matches read as a wall of text there, so a posting's answer now separates the two sides (Razeen, picked from
        mockups): what the role asks for in the terminal's type after a mark (✓ ≈ –), and his evidence under it beside a
        bar. "Show more" had added quotes to matches far above it, which looked like nothing happened; now each group ends
        in one button that says how many are left and shows them there, and "Not mentioned" always shows. A closest match
        has its note and source links, without the quotes. Turned down: opening each match on its own, two columns (lost on a phone),
        cards (heavy), a count on top (reads as a score, and depends on how Claude splits the posting). For later: their
        own posting marked up, which needs exact phrases from Claude, checked in code.
      - This website is on the résumé under Projects, in all three versions (2026-12-28). Its product strategy entry is in
        (2026-12-29). Next: an entry on how it's built; then
        the same download under the chat's answer to a posting pasted straight into Ask.
      - From the résumé to the chat (Razeen, 2026-12-28): under a matched résumé, "See how I match each requirement" fades
        into the Ask page with the posting already sent and the résumé's download above the conversation. A button, not
        automatic, since an answer costs about 16 cents and takes 18 to 63 seconds against the match's 1 cent and 4
        seconds. On Ask rather than turning the résumé page into a chat, so Back returns to the résumé and the chat
        lives on one page.
- [x] Chatbot v0 (live 2026-12-07): `/ask` → `POST /api/chat`. A proxy for the MCP: kill switch
      (`CHAT_ENABLED`), Turnstile on every question, a total budget (`CHAT_BUDGET_USD` = $1.50 until Razeen raises it;
      each question reserves its worst case first), Jev's topic check (`src/lib/gate.ts`, fails open to Claude), then
      Claude with the MCP's tools, instructions and output: Sonnet 5.5 since 2026-12-07 (Razeen's call). On the same
      9 eval cases Sonnet passed 23/27 against Haiku's 6/27, job postings 19/21 against 0/21, at about 15x the cost per
      answer. The cap is $10 in total since 2026-12-10 (Razeen; it was $1.50): with 16,000 output tokens a call and
      100 KB of lookups a question (Razeen, 2026-12-21; it was 50 KB), a question reserves $3.16 to $4.03 worst case (pastes up to
      25,000 characters since 2026-12-22, Razeen; it was 12,000), so about $6 is usable, roughly 40 postings at about $0.15 each (eval at API prices, 2026-12-24). No question text stored. "Ask" is in the nav
      (Razeen, 2026-12-07: linked right away). The privacy page says what goes to TypeSafe AI, Anthropic and Turnstile,
      checked line by line against the code and their terms (2026-12-07). Razeen chose to launch with Jev and disclose
      that TypeSafe's terms give no retention period. Rule: the privacy page changes before the chat sends or keeps anything new.
      Next slice: per-visitor limits (deferred 2026-12-07). Follow-ups: ask TypeSafe in writing about retention and
      marketing use; an eval backend that asks the chatbot itself, so the `chatbot_only` rules can grade it
- [ ] Kinds of message (2026-12-11): the topic check let through only 45 of 63 on-topic messages, and no bare job
      posting. Seven rounds of wording later (Razeen's goal: every on-topic message at 0.5 or more), Jev answers six questions
      per message (career, job posting, this site, a request of Razeen, a greeting, thanks) and the highest score at or above
      0.5 picks the kind. On 167 messages three times each, every career question and posting scored 0.69 or more and 500 of
      501 got their kind. Razeen's calls: career questions, postings and requests go to Claude, and a request it declines
      gets his contact line; site questions, greetings and thanks get fixed replies (the site one links the GitHub repo),
      revisited once the logs show how often each comes up. Jev's timeout is 4 s (was 2 s). Each log line records the kind and the six
      scores, never the text. By-hand piece: `route()` in `src/lib/gate.ts`, specced in `test/gate.test.ts`. Razeen's
      fixed-order version passed 26 of 28 tests, which showed that no order passes every close call; Claude wrote the
      highest-score loop at his request. Watch (Razeen, 2026-12-11): Jev's billed tokens against the budget's
      reservation for it, which they reached at most 25% of on 2026-12-11
- [ ] Cited answers (in progress; citations agreed 2026-12-06, job-fit option B 2026-12-06, shape decided 2026-12-07).
      Razeen's rule (2026-12-07): the chat gives accurate, cited information; narrative and extrapolation come from him,
      not generated per answer, so a list of quotes is an acceptable answer. Covers every answer, not only job postings.
      - Blocks: every résumé bullet, project point, paragraph and profile entry gets a stable id written in the content
        files (an address, not meaning; Razeen approved the 44 ids, 2026-12-07). The build fails on a missing or repeated
        id. Tool output (MCP and chat) carries the ids; each id links to its place on a page. No project pages yet
        (Razeen, 2026-12-07): a project's points link to its résumé line until his write-up exists. Reversed
        2026-12-21: project pages (v2 step 1b), where each point gets its own anchor.
      - Answer: for each thing the question asks about (each requirement, for a posting), the model returns direct matches
        as word-for-word quotes with block ids, its own closest matches in a separate, labeled group, or nothing found.
      - Checks in code before a visitor sees it: every id exists; every quote appears in the block it cites; quotes are
        long enough to mean something; for "nothing found", code runs the site search itself and moves any hit into the
        closest group. A listed skill alone is a closest match, never direct. No second model checks answers for now
        (Razeen, 2026-12-07: unless we see a great need); the eval's judge catches wrong matches offline.
      - Layouts (Razeen, 2026-12-08), picked by the model in the same call: "fit" (a pasted posting, or a role's
        requirements) shows the three groups and no headline; "answer" (everything else) opens with one short sentence
        by the model, then his lines, linked, and points to his email for what the site doesn't cover. The lead is the
        model's only free text besides the notes; code drops it if it rates him, runs long, or names a number or name
        that isn't in its quotes or the question (option C: A, model sentences throughout, was dropped because of the
        extrapolation finding below). First view: the first three of each group, and a button there for the
        rest of it ("Show 9 more"); it leads and gives light details (Razeen, 2026-12-09; by group since 2026-12-28). The chat history and the eval read the whole answer; code lays out the first view the same way
        every time, so unit tests check it, not the judge. Each quote ends in a small numbered pill linking to where
        the site shows it, like a paper's reference; no "Based on" label. A question about his best work covers AI
        agents, scale and reliability, and leadership, each labeled by the kind of role it suits, and code ends it by
        asking what role they hire for (Razeen, 2026-12-08 and 09).
      - Razeen's piece by hand: the group names; he started a code-written opening line, dropped with the headline.
      - Then: an eval backend that asks the chat itself, so the `chatbot_only` rules grade it.
      - Found by the live test (2026-12-07, all labeled real): a fit rating; the meta-agent offered as distributed-systems
        work; "product teams" credited from bullets that don't say it; Kotlin called uncertain instead of searched.
      - Suggested questions (Razeen, 2026-12-10; after this ship): before the first question, starters: "Who is
        Razeen?", "What's the biggest system he's worked on?", "Paste a job posting to see how he fits." (opens the
        box for a paste). After an answer, the model writes up to three follow-ups, each shown under the item it
        relates to: click sends it, "+" puts it in the box to edit. Each must pass Jev's topic check and the lead's check
        (no number, company or technology its answer's quotes or the question don't name); one that fails isn't shown. A match
        behind a "Show more" button brings its follow-up with it (Razeen, 2026-12-12). When
        nothing asked was found, follow-ups can still show, at the end of the answer (Razeen, 2026-12-12). Jev
        checks them before the answer is sent, so each pops in with its match (Razeen, 2026-12-12); it waits at most
        1 s, and a follow-up Jev couldn't check doesn't show. The eval runs the same check and lists them in review.md.
        No check that the site answers a pill's own question (Razeen, 2026-12-12): one that leads to "not on the site"
        gets the same honest reply a typed question would. The keyword search can't tell (it partly matched a made-up
        "Which load-testing tool did he use?"), and asking each pill first would triple an answer's cost. Revisit if
        pills often dead-end, with search by meaning.
      - Live steps (Razeen, 2026-12-11): while Claude works, the Worker streams a phrase for each lookup, written by
        code from the tool and what it was given, in the present tense (`STEPS` in chat-config.ts), then the answer.
        Each is at most 8 words, and a project goes by its id as words, so none needs a name written (2026-12-12).
        The page's wait shows them in its rotation: lookups first, oldest first, each once; the fixed phrases loop; the
        slow ones take over as before. Fixed replies stay one JSON. Razeen wrote `nextPhrase` (wait.ts).
      - The chat's look (Razeen, 2026-12-12, picked from a demo): terminal style, read like a text conversation. It
        starts centered with the starters; the first question drops the box to the bottom and the conversation fills
        the window. The question is boxed on the right, the answer on the left, each under a small label. Each phrase
        types in after a block cursor; the bar is 10 blocks, the leading one filled in eighths so a slow answer's crawl
        still shows (his idea), on the same pacing. Under it, the faint lines are rows of the bar's light shade with a
        darker band stepping across. What moves does so smoothly since 2026-12-28 (it jumped in a few steps,
        8-bit style, which read as lag to him once answers were real); the cursor, typing, bar and faint lines still
        step. Reduced motion turns it off. Enter sends; Shift+Enter is a new line. A paste longer than the box holds turns the box red, with the
        warning under it in red. A window too short for the conversation (a phone held sideways) scrolls the whole
        page instead, with the box stuck to the bottom.
      - Narrow screens (Razeen, 2026-12-12): below 30rem, where the header no longer fits on one line, the links and
        the color mode move into a ☰ menu under the header (the browser's popover: Escape and a tap outside close it).
      - A visitor who leaves mid-answer (Razeen, 2026-12-12): the answer stops, what it spent is settled, and the log
        line says "left", so the question still counts. Cloudflare's request.signal tells the Worker; local dev never
        fires it, so check it once on the live site.
      - Reusing answers to cut cost (Razeen, 2026-12-10; next iteration): preset answers for the starters, written once,
        checked by the same code and reviewed by him, with some variety so they aren't static. Saved answers for repeated
        typed questions are the eventual goal; they mean storing something derived from each question, so they wait for
        the question-logging decision and a privacy page change. Prompt caching is on since 2026-12-10.
      - Retrieval (Razeen, 2026-12-10): the chat stays a pure MCP client, so it keeps testing the MCP; it adds only
        what the MCP shouldn't (checked quotes, layout, the wait, budget, bot check). The keyword search can't find a
        line that uses other words ("cost tradeoff" missed "$0.10/month" in the eval), so an empty find_experience now
        says to read get_resume, for every assistant. If misses continue, the MCP serves the whole résumé as a
        resource (about 5,700 tokens today) for the chat to load, still through the MCP; no switch around it, no tags.
        Next, after the project write-ups: search by meaning (RAG) behind find_experience, with evals to check whether it helps (Razeen, 2026-12-29). An embedding service would see every
        question, so the privacy page changes first. The home page's backlog says RAG is being looked into.
      - Tried and dropped (Razeen, 2026-12-24): a check in code that sent back the lines of a posting the chat's
        requirement list left out, before its facts. On three postings the pass rate went from 63% to 72%, but most of the gain
        was there before the check acted, and an answer went from 36 to 50 seconds and from $0.15 to $0.21 at API prices. Bring it
        back if the live chat skips lines: the code and numbers are in `.private/skipped-lines-check/`.
      - Equivalent terms and a check on "the site doesn't show X" (branch `missing-claims-check`, 2026-12-24, not live): the
        search also tries a term's other names (`same-terms.ts`), and code takes out of a note what it calls missing when
        the site shows it (`on-record.ts`). Same day, same seven postings: 29 of 42 against 28 of 42 for the live version, so
        no change in the pass rate; about 1 answer in 14 had a line corrected. None of the 27 answers that failed that day
        failed over a term the site shows under another name: most left out a line of the posting, or put weak or only
        related evidence under a direct match. Tried first and dropped: asking the chat to
        list what's missing in a field of its own, which took weak quotes under direct matches from 2 answers to 13.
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
