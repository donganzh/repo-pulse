# repo-pulse

Turns a GitHub repository's collaboration data into insights — leaderboards,
flow metrics, weekly trends — plus an LLM-written narrative where **every
cited number is validated against the real payload before the response is
allowed out**.

Built for the Loop home assignment · [NOTES.md](NOTES.md) (submission notes)
· [docs/DESIGN.md](docs/DESIGN.md) (tradeoffs)

![repo-pulse UI](docs/screenshot-ui.png)

## Quickstart (~60 seconds)

> Prereqs: Node 22+ and pnpm (no pnpm? `corepack enable` — it ships with
> Node, and this repo pins the exact pnpm version), plus a **read-only
> GitHub token** — GitHub's GraphQL API has no anonymous access, even for
> public repos. See [Getting the credentials](#getting-the-credentials).

```bash
pnpm install
GITHUB_TOKEN=$(gh auth token) pnpm --filter @repo-pulse/server dev
```

```bash
curl "localhost:3000/api/v1/repos/vitest-dev/vitest/insights?from=2026-05-01&to=2026-06-01"
curl "localhost:3000/api/v1/repos/vitest-dev/vitest/narrative?from=2026-05-01&to=2026-06-01"
```

The narrative endpoint additionally needs `ANTHROPIC_API_KEY` — without it,
it answers a clear 503 and everything else keeps working.

**One-command run (API + UI on :3000):**

```bash
GITHUB_TOKEN=... ANTHROPIC_API_KEY=... docker compose up --build
# or: cp .env.example .env, fill it in, then just `docker compose up --build`
```

**Frontend dev mode:** `pnpm --filter @repo-pulse/web dev` → http://localhost:5173

## Getting the credentials

### `GITHUB_TOKEN` — required, takes about a minute

Any of these three works; all are read-only with access to public data only.

1. **GitHub CLI (fastest)** — if you have `gh` installed and logged in:
   ```bash
   GITHUB_TOKEN=$(gh auth token)
   ```
2. **Fine-grained PAT (recommended for a fresh token)** —
   github.com → your avatar → **Settings** → **Developer settings** →
   **Personal access tokens** → **Fine-grained tokens** → **Generate new
   token**. Give it a name and expiry, leave *Repository access* on
   **"Public repositories (read-only)"** (the default), grant **no** extra
   permissions, and generate. Copy the `github_pat_…` value.
3. **Classic PAT** — same page → **Tokens (classic)** → **Generate new
   token (classic)** → tick only the **`public_repo`** scope → generate.

Booting without a token fails fast with a message explaining exactly this.

### `ANTHROPIC_API_KEY` — optional, enables `/narrative`

1. Sign in at **console.anthropic.com** (an Anthropic *API* account with
   billing — separate from a claude.ai subscription).
2. **Settings → API keys → Create key**, copy the `sk-ant-…` value — it is
   shown only once.
3. Cost ballpark: each `/narrative` call is a single model invocation —
   typically a few cents.

Without this key, `/insights`, the UI, and the whole test suite still work;
`/narrative` answers `503` with a message telling you what to set.

Set both as environment variables (inline, or `cp .env.example .env` and
fill it in — the `.env` file is read by `docker compose`; the bare `pnpm
dev` path takes them from the shell).

## How it fits together

```
request ──▶ zod validation ──▶ ActivityProvider ──▶ pure metric fns ──▶ JSON
                                │ (interface)
                                ├─ GitHubProvider: 3 GraphQL queries + 2
                                │  stale counts, paginated, page-budgeted
                                └─ SQLite query cache (TTL, validated-
                                   before-cache; ~5ms warm vs ~2s cold)

/narrative = same pipeline ──▶ Claude (structured output) ──▶ evidence
             validator: every metric_path must resolve + match (1% tol);
             retry once with errors fed back, then fail loud with 502
```

A background worker (`SYNC_REPOS`) keeps configured repos warm on an
interval. Adding another integration (GitLab, Jira, …) is one
`ActivityProvider` implementation plus one case in
`server/src/providers/factory.ts` — routes, metrics, narrative, and UI are
provider-agnostic.

## API

```
GET /healthz
GET /api/v1/repos/{owner}/{repo}/insights?from=YYYY-MM-DD&to=YYYY-MM-DD
GET /api/v1/repos/{owner}/{repo}/narrative?from=YYYY-MM-DD&to=YYYY-MM-DD
```

`from`/`to` are inclusive UTC dates; default is the trailing 30 days, cap
180. Errors are `application/problem+json` with meaningful statuses (400
invalid input, 404 unknown repo, 502/503/504 upstream failures with detail).

### Metrics — what they mean, and why

| Field | Meaning | Why it's here |
|---|---|---|
| `contributors` | commits to the default branch, lines ±, active days | who builds, and how concentrated the work is |
| `reviewers` | reviews on PRs merged in the window (approvals / changes-requested; self-reviews, bots, unsent drafts excluded) | who carries the review load |
| `reviewers.review_concentration` | top reviewer's share of all reviews (0..1) | **the headline number** — a bus-factor signal; a team can look healthy on commits while one person silently gates every merge |
| `pr_flow` | merged count, median + p90 hours-to-merge (nearest-rank) | fast median + slow p90 = a stalled long tail, invisible in averages |
| `issue_flow` | closed count, median hours-to-close, top closers (final CLOSED_EVENT actor) | who actually finishes things |
| `trends.weekly` | 7-day buckets of commits / merges / closes / reviews; sums reconcile exactly with the totals above | direction, not just level — "is it slowing down?" |
| `stale` | open PRs/issues with no update ≥14 days (current state, not window-scoped) | what's rotting in the queue right now |
| `meta.truncated` | per-source flags when page budgets capped a fetch | counts become floors, never silently wrong; the LLM lowers confidence |
| `meta.bots` | bot commits/reviews excluded from leaderboards | bot churn shouldn't win a leaderboard |

Unlinked git emails appear under their git author name. GitHub's Copilot
agent commits under the plain login `Copilot` and counts as human — a
documented limitation (its *reviews* are flagged as bots).

### The narrative contract

`/narrative` returns `{ narrative, hypothesis: { statement, confidence },
evidence: [{ claim, metric_path, value }], insights }`. Every evidence item
must resolve to a real scalar in the embedded payload and match its value.
Validated server-side; one retry with the errors fed back; then 502. The UI
re-resolves each citation and shows ✓/≠ per row.

## Development

```bash
pnpm test           # 58 vitest specs, no network (Fakes for GitHub + LLM)
pnpm -r typecheck   # TS strict everywhere
pnpm lint           # Biome
EVAL_FAKE=1 pnpm --filter @repo-pulse/evals eval        # eval plumbing check
ANTHROPIC_API_KEY=... pnpm --filter @repo-pulse/evals eval  # live evals + judge
```

The eval harness ([evals/README.md](evals/README.md)) runs 8 planted-story
fixtures with objective checks, hallucination canaries, and an LLM judge.
Last live run: 8/8 pass, judge faithfulness 5.0.

## Configuration

| Variable | Default | Notes |
|---|---|---|
| `GITHUB_TOKEN` | — **required** | read-only PAT |
| `ANTHROPIC_API_KEY` | unset | enables `/narrative` |
| `ANTHROPIC_MODEL` | `claude-opus-4-8` | narrative + eval judge |
| `PROVIDER` | `github` | activity source (see `providers/factory.ts`) |
| `PORT` / `HOST` | `3000` / `127.0.0.1` | `HOST=0.0.0.0` in containers |
| `CACHE_DB_PATH` | `data/cache.db` | SQLite query cache |
| `CACHE_TTL_SECONDS` | `600` | upstream response TTL |
| `MAX_WINDOW_DAYS` | `180` | request window cap |
| `SYNC_REPOS` | empty | `owner/repo,owner/repo` to keep warm |
| `SYNC_INTERVAL_SECONDS` | `900` | warmer cadence |
| `WEB_DIST` | unset | serve built frontend from the API process |
| `LOG_LEVEL` | `info` | pino; auth headers always redacted |
