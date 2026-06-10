# repo-pulse — project conventions

Small service: GitHub collaboration insights + LLM narrative. Loop home
assignment. Reviewed like a teammate's PR — correctness, security,
performance, operability, judgement.

## Loop protocol

`.loop/STATE.md` is the memory and single source of truth for progress.
Every working cycle: read it, do the top backlog item, verify, update it,
commit. Maker/checker split: implementation is never declared done by the
agent that wrote it — run the review gate (backlog #9) before claiming core
complete.

## Stack & commands

- pnpm workspaces: `server/` (Fastify API), `web/` (React+Vite), `evals/`.
- `pnpm -r typecheck` · `pnpm -r test` (Vitest) · `pnpm lint` (Biome)
- Dev server: `pnpm --filter server dev` (tsx watch). Needs GITHUB_TOKEN;
  for local dev use `GITHUB_TOKEN=$(gh auth token)` inline — NEVER write a
  token into a file.

## Invariants (violating any of these is a bug, not a style issue)

1. No token in repo, logs, error messages, or test fixtures. Pino redaction
   covers authorization headers; errors from the GitHub client are wrapped,
   never rethrown raw (raw errors can embed request headers).
2. Every number the LLM narrative cites must resolve to a real value in the
   insights payload — `validateEvidence()` enforces it; one retry, then fail
   loud. No silent fallback text.
3. External calls (GitHub, Anthropic) only through their injected interface
   (`GitHubGateway`, `NarrativeGenerator`). Tests use the Fakes; no network
   in unit tests.
4. All request input zod-validated at the route boundary; owner/repo
   charset-checked before being interpolated into any query string.
5. Errors: problem+json shape everywhere; no catch-all returning 200/null.

## Style

- TS strict, ESM, no `any` (use `unknown` + narrowing).
- Comments only for non-obvious constraints (see invariants), never narration.
- Small files, one purpose each; pure functions for metric math.
