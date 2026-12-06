# Portfolio site

See PLAN.md for the thesis, phases and open items.

## Rules
- Every fact lives in `content/*.yaml` as a claim with a `source` (resume, linkedin, razeen). Pages and
  the MCP server read only `generated/content.json`, built from those files. Never hard-code a fact in a page.
- Never add or change a claim without Razeen's approval. Never write chapter summaries or posts: those are his.
- No Amazon-internal names, IDs or incident data, and no phone or pay. Location: only "Based in Austin, TX"
  (approved 2026-12-05), never a street or zip code. `npm run content`
  enforces this, using the uncommitted `.private-terms` list.
- Résumé PDFs and LinkedIn exports stay out of git.

## Code structure
- Shared logic and shared text live in small modules in `src/lib/`, one job each. Every consumer (pages,
  the MCP server, build scripts, later the chatbot and the nightly job) imports from them. Never copy logic
  or text between consumers: if a second place needs it, extract it into a module first.
- Today: `config.ts` (site URL), `content.ts` (content and lookups), `dates.ts`, `search.ts`, `tools.ts`
  (MCP tool text for both the server and the /mcp page), `schema.ts` and `checks.ts` (content rules).
- Modules take their inputs as arguments (such as the content), so they compose and can be tested alone.
- Create a module when its code exists, not ahead of it (scripted answers and the question log come in v2).

## Commands (Node 22: `nvm use`)
- `npm run dev`: site at localhost:4321 (no /mcp)
- `npm run preview`: the real Worker, site and /mcp, at localhost:8787
- `npm test`: content checks and MCP tests
- `npx astro check`: types
- `npm run resume`: website PDF → `public/resume.pdf` (needs `brew install tectonic`); `npm run resume:private`:
  your own copy with phone, in `resume/`. `npm run build` includes the website PDF.
