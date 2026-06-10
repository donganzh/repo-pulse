# repo-pulse — Loop State

This file is the loop's memory. Every cycle: read this file, take the top
unblocked backlog item, implement it, verify it, update this file, commit.
If context is lost, this file is sufficient to resume.

Updated: 2026-06-09 23:30 (final cycle — all core + all four bonuses done)

## Goal — definition of done (verifiable)

Core (must all hold before any bonus work starts):
- [ ] `pnpm -r typecheck`, `pnpm -r test`, `pnpm lint` all green
- [ ] `GET /api/v1/repos/:owner/:repo/insights?from&to` returns contributor /
      reviewer / PR-flow / issue-flow metrics; numbers verified against
      fixtures in unit tests AND one live repo (curl evidence in .loop/evidence/)
- [ ] `GET /api/v1/repos/:owner/:repo/narrative?from&to` returns
      { narrative, hypothesis{statement, confidence}, evidence[] } where every
      evidence item resolves to a real value in the insights payload
      (enforced by code, covered by tests, Fake LLM in CI)
- [ ] Input validation: owner/repo charset, ISO dates, window cap; structured
      problem+json errors; upstream 403/404/timeout mapped sensibly
- [ ] GITHUB_TOKEN / ANTHROPIC_API_KEY never appear in logs (redaction test)
- [ ] README quickstart works in ≤60s with just a GITHUB_TOKEN

Bonuses (strict order, each gated on the previous being green):
- [ ] Eval harness for the narrative prompt (`pnpm eval`)
- [ ] Dockerfile + docker-compose.yml (one-command run)
- [ ] React frontend: date-range picker, leaderboards, narrative card
- [ ] Background sync worker pre-warming the cache for configured repos

Exit criteria for the whole loop: adversarial review workflow run, confirmed
findings fixed, NOTES.md written (run instructions, architecture tour, next
steps, AI usage), all evidence captured.

## Locked decisions

- Integration: GitHub **GraphQL** API (token required — assignment expects a
  read-only PAT; GraphQL kills the N+1 on PR reviews). 3 query shapes:
  commit history, merged PRs + reviews via search, closed issues + closer.
- Stack: pnpm workspaces (`server`, `web`), TS 5 strict ESM, Fastify 5,
  zod v4 (env + routes + LLM output), better-sqlite3 query-level cache
  (deliberately NOT an ORM — one cache table; tradeoff documented), Vitest 3,
  Biome, React 19 + Vite + TanStack Query.
- LLM: Claude API behind `NarrativeGenerator` interface + Fake for tests.
  Evidence chain post-validated against the insights payload; one retry on
  validation failure, then explicit error (no silent fallback).
- Git: work on `feature/core-service`; explicit staging only.

## Backlog (ordered; do not reorder without noting why)

| # | Task | Verify by |
|---|------|-----------|
| 1 | Scaffold workspaces, tsconfig, Biome, Vitest wiring | `pnpm -r typecheck` green on empty skeleton |
| 2 | Config module (zod env) + Fastify app factory + /healthz | unit test + curl /healthz |
| 3 | GitHub GraphQL client + Fake + SQLite cache layer | unit tests w/ Fake; queries match validator agent findings |
| 4 | Insights computation (pure functions) — TDD, fixtures first | numbers add up by hand on fixtures |
| 5 | /insights route: validation, errors, wiring | fastify.inject tests incl. error paths |
| 6 | Narrative: Claude client, schema, evidence validation, /narrative route | tests w/ Fake; live smoke if key present |
| 7 | Log redaction + security pass | redaction test; grep logs for token |
| 8 | Live verification vs real repo | curl outputs saved to .loop/evidence/ |
| 9 | REVIEW GATE: adversarial workflow (correctness/security/perf/tests/simplicity), fix confirmed findings | review report; fixes committed |
| 10 | Eval harness | `pnpm eval` runs; gates documented |
| 11 | Docker + compose | `docker compose up` serves /healthz |
| 12 | Frontend | manual demo + screenshot in evidence |
| 13 | Sync worker | warmed-cache test; logs show cycle |
| 14 | README + NOTES.md final; final review pass | reread everything; quickstart timed |

## Done

- Cycle 0: PDF read; decisions asked & locked with user; repo initialized;
  this state file created. Background agent `gql-validator` dispatched to
  validate the 3 GraphQL queries against the live API (results land here).
- Cycles 1-7 (2026-06-09): tasks 1-8 complete. 45/45 tests, lint+typecheck
  green. Live verification PASSED: merged 120=120, closed 58=58, commits
  115=115 vs independent gh queries (evidence/live-verification.md). Cache
  hit serves in 5.5ms. Stack: Fastify 5, zod 4, better-sqlite3, Anthropic
  SDK (claude-opus-4-8 default, messages.parse + zodOutputFormat).
- User Q&A: explained Fastify-vs-Next.js, REST-surface/GraphQL-upstream
  split, confirmed nothing pushed to GitHub yet (publish only on request).
- REVIEW GATE (38 agents): 1 confirmed finding (reviewsTruncated dropped),
  1 real-but-skippable (no single-flight → documented). 31 verifier agents
  died on the Claude session limit (resets 3am Toronto) — their finding
  titles survived; each was verified INLINE against the source and fixed or
  documented (see fix(review-gate) commit + DESIGN.md tradeoffs).
- Bonuses all done: eval harness (calibrated, fake 0% by design), Docker
  (image builds + container smoke: healthz/UI/live API green; root-caused
  a pnpm-11 minimumReleaseAge failure → pinned packageManager pnpm@9.15.0),
  React frontend (terminal/matrix theme per Barton; alignment fix; verified
  in browser, screenshots in evidence/), sync worker (wired via SYNC_REPOS).
- README + NOTES.md written. Final: 55/55 tests, typecheck/lint clean.

## Remaining for Barton (not loop-completable)

1. ANTHROPIC_API_KEY — live /narrative smoke + live eval run
   (`ANTHROPIC_API_KEY=... pnpm --filter @repo-pulse/evals eval`).
2. Read the code (comprehension-debt rule); tweak NOTES.md §4 voice.
3. Publish decision: create GitHub repo + push, or zip with .git.
4. Optional: re-run the multi-agent review after 3am if more adversarial
   passes are wanted.

## Findings / open questions

- Copilot-agent commits use plain login "Copilot" (no [bot] suffix, User
  node, /users/Copilot 404s) → counted as human; Copilot reviews ARE
  flagged Bot. Inconsistent — review gate to decide fix vs document.

- ANTHROPIC_API_KEY not set in user's shell — build with Fake; user adds key
  for live demo + evals. Remind in final summary.
- gh CLI authenticated as `donganzh` — dev token via `gh auth token`
  (never write it to disk or .env).
- gql-validator results (2026-06-09, live API): all 3 queries valid VERBATIM,
  cost=1 point each (5000/hr budget — generous). Required code defenses:
  1. commit `author.user` CAN be null (observed live; unlinked git email) —
     fall back to author.name/email for identity.
  2. PR `author` / ClosedEvent `actor` nullable (deleted "ghost" users).
  3. Pagination: 100/page max; search has 1000-result hard cap — cap window
     ≤180d, bound pages, surface `meta.truncated`, never silently drop.
  4. Window semantics: search `from..to` is INCLUSIVE both ends; commit
     history `until:` is a timestamp. Normalize: [fromT00:00:00Z,
     toT23:59:59Z] so both sources agree.
  5. Bots appear as normal logins in reviews (observed:
     chatgpt-codex-connector). Add `__typename` (User|Bot) to author fields;
     exclude bots from leaderboards, count them in meta.
  6. `type:ISSUE` works for PR search, NOT deprecated; `type:PR` does not
     exist. Token: GraphQL has NO unauthenticated mode; classic PAT needs
     public_repo (or repo); fine-grained PAT with public-repo read works.
