# repo-pulse

A small service that turns a GitHub repository's collaboration data into
insights — contributor/reviewer leaderboards, PR/issue flow metrics, and an
LLM-written narrative where **every cited number is validated against the
real payload** before it reaches you.

Built for the Loop home assignment. Submission notes: [NOTES.md](NOTES.md).
Design and tradeoffs: [docs/DESIGN.md](docs/DESIGN.md).

## Quickstart (~60 seconds)

Prereqs: Node 22+, pnpm 9+, and a read-only GitHub token (GitHub's GraphQL
API has no anonymous access — a fine-grained PAT with public-repo read, or a
classic PAT with `public_repo`, is enough; `gh auth token` works too).

```bash
pnpm install
GITHUB_TOKEN=$(gh auth token) pnpm --filter @repo-pulse/server dev
```

Then:

```bash
curl "localhost:3000/api/v1/repos/vitest-dev/vitest/insights?from=2026-05-01&to=2026-06-01"
curl "localhost:3000/api/v1/repos/vitest-dev/vitest/narrative?from=2026-05-01&to=2026-06-01"
curl localhost:3000/healthz
```

The narrative endpoint needs `ANTHROPIC_API_KEY` as well; without it the
endpoint answers a clear 503 (everything else works).

### Docker (one command)

```bash
GITHUB_TOKEN=... ANTHROPIC_API_KEY=... docker compose up --build
# API + frontend at http://localhost:3000
```

### Frontend (dev mode)

```bash
pnpm --filter @repo-pulse/web dev   # http://localhost:5173, proxies /api → :3000
```

## API

```
GET /healthz
GET /api/v1/repos/{owner}/{repo}/insights?from=YYYY-MM-DD&to=YYYY-MM-DD
GET /api/v1/repos/{owner}/{repo}/narrative?from=YYYY-MM-DD&to=YYYY-MM-DD
```

`from`/`to` are inclusive calendar dates (UTC); default is the trailing 30
days, maximum window 180 days. Errors are `application/problem+json` with
meaningful statuses (400 invalid input, 404 unknown repo, 502/503/504 for
upstream failures with detail).

### What the metrics mean (and why these)

- **contributors** — commits to the default branch with lines added/removed
  and distinct active days. Authors whose git email isn't linked to a GitHub
  account appear under their git name. Bots (`__typename Bot` or `[bot]`
  suffix) are excluded from leaderboards and counted in `meta.bots`.
- **reviewers** — submitted reviews on PRs merged in the window (approvals
  and changes-requested broken out; self-reviews, bot reviews, and unsent
  PENDING drafts excluded). `review_concentration` is the top reviewer's
  share of all reviews — a bus-factor signal: a team can look healthy on
  commit counts while one person silently gates every merge. That gap
  between "who ships" and "who approves" is the most interesting single
  number here, and it's what the narrative endpoint reasons about.
- **pr_flow** — merged count plus median and p90 hours from PR creation to
  merge (nearest-rank percentiles). The median/p90 split matters: a fast
  median with a slow p90 means a stalled long tail, not general slowness.
- **issue_flow** — issues closed, median hours-to-close, top closers
  (attributed via the final CLOSED_EVENT actor).
- **meta.truncated** — page budgets cap each source (commits/PRs/issues at
  500 rows; reviews at 50 per PR). When a flag is true, counts are floors,
  never silently wrong; the narrative is instructed to lower its confidence.

### The narrative contract

`/narrative` returns `{ narrative, hypothesis: { statement, confidence },
evidence: [{ claim, metric_path, value }], insights }`. Every evidence item
must resolve to a real scalar in the embedded insights payload and match its
value (1% tolerance for numbers). The server validates this, retries once
with the validation errors fed back, then fails loud with a 502 — the model
never gets to invent numbers silently.

## Development

```bash
pnpm -r typecheck   # TS strict across server/web/evals
pnpm test           # 55 vitest specs, no network
pnpm lint           # Biome
EVAL_FAKE=1 pnpm --filter @repo-pulse/evals eval   # eval harness plumbing check
ANTHROPIC_API_KEY=... pnpm --filter @repo-pulse/evals eval  # live evals + LLM judge
```

The eval harness (see [evals/README.md](evals/README.md)) runs 8
planted-story fixtures through the narrative prompt with objective checks,
hallucination canaries, and an LLM judge — run it before changing the
prompt or model.

## Configuration

| Variable | Default | Notes |
|---|---|---|
| `GITHUB_TOKEN` | — (required) | read-only PAT |
| `ANTHROPIC_API_KEY` | unset | enables `/narrative` |
| `ANTHROPIC_MODEL` | `claude-opus-4-8` | narrative + eval judge model |
| `PORT` / `HOST` | `3000` / `127.0.0.1` | use `HOST=0.0.0.0` in containers |
| `CACHE_DB_PATH` | `data/cache.db` | SQLite query cache |
| `CACHE_TTL_SECONDS` | `600` | upstream response TTL |
| `MAX_WINDOW_DAYS` | `180` | request window cap |
| `SYNC_REPOS` | empty | comma-separated `owner/repo` list to keep warm |
| `SYNC_INTERVAL_SECONDS` | `900` | warmer cadence |
| `WEB_DIST` | unset | serve built frontend from the API process |
| `LOG_LEVEL` | `info` | pino level; auth headers always redacted |
