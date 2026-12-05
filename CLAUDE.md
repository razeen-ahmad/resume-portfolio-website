# Portfolio site

See PLAN.md for the thesis, phases and open items.

## Rules
- Every fact lives in `content/*.yaml` as a claim with a `source` (resume, linkedin, razeen). Pages and
  the MCP server read only `generated/content.json`, built from those files. Never hard-code a fact in a page.
- Never add or change a claim without Razeen's approval. Never write chapter summaries or posts: those are his.
- No Amazon-internal names, IDs or incident data, and no location, phone or pay. `npm run content`
  enforces this, using the uncommitted `.private-terms` list.
- Résumé PDFs and LinkedIn exports stay out of git.

## Commands (Node 22: `nvm use`)
- `npm run dev`: site at localhost:4321 (no /mcp)
- `npm run preview`: the real Worker, site and /mcp, at localhost:8787
- `npm test`: content checks and MCP tests
- `npx astro check`: types
