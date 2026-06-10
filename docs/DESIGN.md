# Design — repo-pulse

2026-06-09. Decisions locked with Barton (integration, stack, LLM, bonus
scope) before implementation started.

## What it is

REST service answering: *"what happened in this repo's collaboration over a
period, and what's the story behind the numbers?"*

```
GET /healthz
GET /api/v1/repos/{owner}/{repo}/insights?from=YYYY-MM-DD&to=YYYY-MM-DD
GET /api/v1/repos/{owner}/{repo}/narrative?from=YYYY-MM-DD&to=YYYY-MM-DD
```

### /insights — the metric and why

Composite "team flow" snapshot over the window:

- **contributors**: commits to default branch, lines added/removed, active
  days — who is building, and how concentrated is the work.
- **reviewers**: reviews submitted, approvals, changes-requested, distinct
  PRs touched — who carries the review load. Includes
  `review_concentration` (top reviewer's share of all reviews): a bus-factor
  signal — the most interesting single number here, because a team can look
  healthy on commit counts while one person silently gates every merge.
- **pr_flow**: merged count, median + p90 hours-to-merge.
- **issue_flow**: closed count, top closers, median hours-to-close.

Chosen because each is independently meaningful, and together they support
a *causal* story (e.g. "p90 time-to-merge doubled while review concentration
hit 78% → review bottleneck") — which is exactly what the narrative endpoint
needs to say something non-trivial.

### /narrative — LLM synthesis with guardrails

Input: the same insights payload. Output (strict schema):

```json
{
  "narrative": "...few sentences...",
  "hypothesis": { "statement": "...", "confidence": 0.7 },
  "evidence": [ { "claim": "...", "metric_path": "pr_flow.p90_hours_to_merge", "value": 96.5 } ]
}
```

Guardrail: `validateEvidence()` resolves every `metric_path` against the
real payload and compares `value` (small numeric tolerance). Invalid → one
retry with the validation errors fed back → still invalid → 502-style
problem+json. The model never gets to invent numbers silently.

## Architecture

```
server/src/
  config.ts        zod-parsed env (fail fast at boot)
  app.ts           Fastify factory (DI: gateway, narrator, clock)
  routes/          insights.ts, narrative.ts, health.ts
  github/          gateway.ts (interface + types), graphql.ts (real impl),
                   fake.ts (test impl), queries.ts (3 query documents)
  cache/           sqlite.ts (query-level cache: key, json, fetched_at, TTL)
  insights/        compute.ts (pure functions over fetched rows)
  llm/             narrator.ts (interface), claude.ts, fake.ts,
                   evidence.ts (validator)
  errors.ts        problem+json helpers, upstream error mapping
web/               React 19 + Vite + TanStack Query, one page
evals/             narrative prompt evals (objective + LLM-judge)
```

Data flow: route → validate input → gateway (SQLite cache → GitHub GraphQL
on miss) → pure compute → respond. Narrative route additionally → narrator
→ evidence validation → respond.

## Key tradeoffs (for NOTES.md)

- **GraphQL over REST**: one client, 3 queries, no N+1 per-PR review calls;
  cost: token required even for public repos (assignment expects a PAT).
- **Query-level cache over normalized tables**: honest about what it is
  (rate-limit protection + repeat-query speed), ~40 lines instead of a
  schema + migrations. The gateway interface is where normalized storage
  would slot in later; sync worker pre-warms the same cache.
- **No ORM**: one table doesn't justify Drizzle; raw better-sqlite3 reads
  clearer. (better-sqlite3 is synchronous — fine for single-row KV ops;
  documented as a known limit under heavy concurrency.)
- **search() 1000-result cap & page caps**: windows are capped (≤180 days)
  and page counts bounded; truncation is surfaced in `meta.truncated`, never
  silent.

## Security

- Token only via env; pino redacts auth headers; upstream errors wrapped.
- owner/repo validated (`[A-Za-z0-9-]{1,39}` / `[A-Za-z0-9._-]{1,100}`)
  before query interpolation — also prevents search-query injection
  (e.g. `repo:a/b is:pr` smuggling via crafted owner).
- Insights payload (untrusted-ish: derived from public GitHub content like
  PR titles? — no: only logins + numbers are sent to the LLM, never free
  text from the repo → prompt-injection surface minimized by construction).

## Testing

- Pure metric math: fixture-driven unit tests (hand-checked expected values).
- Routes: `fastify.inject` with Fakes — happy path + invalid input + upstream
  403/404/timeout + evidence-validation failure.
- Redaction: log capture test asserting token absence.
- Evals (bonus): fixtures with known stories; objective checks (schema,
  evidence resolution, no hallucinated logins) + LLM-as-judge rubric.
