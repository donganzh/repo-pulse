# Submission notes

## 1. How to run it locally

See the README quickstart — short version:

```bash
pnpm install
GITHUB_TOKEN=<read-only PAT> ANTHROPIC_API_KEY=<optional> pnpm --filter @repo-pulse/server dev
curl "localhost:3000/api/v1/repos/vitest-dev/vitest/insights?from=2026-05-01&to=2026-06-01"
```

or `GITHUB_TOKEN=... docker compose up --build` for API + UI on :3000.
`pnpm test` (55 specs, no network), `pnpm -r typecheck`, `pnpm lint`.

## 2. Architecture tour and main decisions

It's a Fastify 5 + TypeScript (strict) service in a pnpm workspace:
`server/` (API), `web/` (React 19 + Vite single page), `evals/` (narrative
prompt evals). The request path is deliberately boring: route → zod
validation → `GitHubGateway` (SQLite query-cache → GitHub **GraphQL** on
miss) → pure metric functions → response. The narrative route runs the same
pipeline, then a `NarrativeGenerator` (Claude, structured output via
`messages.parse` + zod) whose evidence chain is post-validated against the
actual payload — resolve every `metric_path`, compare every value, retry
once with the errors fed back, then 502. Both external dependencies sit
behind injected interfaces with Fakes, so the whole test suite runs without
a network.

The provider boundary is explicit: `ActivityProvider`
(`server/src/providers/types.ts`) is the contract, GitHub is the sole
implementation, and a `PROVIDER` env + factory select it — adding GitLab is
one adapter plus one enum case, with routes/metrics/narrative/UI untouched.

Decisions worth defending: **GraphQL upstream instead of REST** (PRs with
nested reviews arrive in ~3 paginated queries at a measured rate-limit cost
of 1 point each, instead of one REST call per PR; the price is that a token
is required, which the assignment expects anyway). **A query-level SQLite
cache instead of normalized tables** — honest about what it is (rate-limit
protection + repeat-query speed, warm hits in ~5ms vs ~2s cold), with the
gateway interface as the seam where real storage would slot in; the
background warmer (`SYNC_REPOS`) pre-fills the same cache. **Truncation as
a first-class signal**: page budgets bound every fetch, and any cap shows
up in `meta.truncated` (the LLM is instructed to lower confidence when it's
set) rather than silently undercounting. Window semantics are normalized
(inclusive calendar dates) because GitHub's search ranges and commit
timestamps disagree at the boundary — verified against the live API before
the client was written.

## 3. What I'd do next with another day

- Single-flight memoization on cache misses (concurrent identical requests
  currently each pay the upstream fan-out — accepted for this scale, noted
  in docs/DESIGN.md).
- Configurable bot identity list: GitHub's Copilot agent commits under the
  plain login `Copilot` and evades structural bot detection (its reviews
  are caught; its commits count as human). Documented limitation.
- Live-run the eval suite and tune the narrative prompt against the LLM
  judge (the harness is built and calibrated with a known-bad generator;
  the live pass needs an API key).
- Rate limiting / auth on the service itself if it ever fronts a token
  with private scopes (today: read-only public PAT assumed, documented).

## 4. What AI was used for, and how

This project was built with Claude Code, deliberately structured as a
"loop" rather than ad-hoc prompting — the working state lives in
`.loop/STATE.md` (goals, backlog, findings, evidence), so the process is
auditable in-repo:

- **Before implementation**: a checker agent validated all three GraphQL
  query shapes against the live API and found the data hazards (null
  `author.user` on commits, ghost actors, bots appearing as plain
  reviewers, inclusive-vs-exclusive window semantics) that became test
  fixtures and code defenses.
- **Implementation**: written by the agent under TDD with hand-derived
  fixture expectations; every endpoint live-verified against independent
  GitHub queries (merged 120=120, closed 58=58, commits 115=115 —
  `.loop/evidence/live-verification.md`).
- **Review**: an adversarial multi-agent review gate (five reviewers along
  this rubric's dimensions, each finding then re-verified by a skeptic
  against the source) produced the fixes in the `fix(review-gate)` commit —
  e.g. a silently-dropped review-truncation flag and a cache-poisoning
  window.
- **Evals**: the narrative prompt ships with a planted-story eval harness
  (objective checks + hallucination canaries + LLM judge) calibrated with a
  known-bad template generator.

Every line was reviewed before committing; the test expectations were
derived on paper rather than copied from program output, and the numbers
were cross-checked against GitHub directly.
