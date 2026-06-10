import { z } from "zod";
import { OWNER_RE, REPO_RE, type RepoRef } from "./providers/types.js";

const schema = z.object({
  /** Activity source. Single member today — extend together with
   * providers/factory.ts when adding an integration. */
  PROVIDER: z.enum(["github"]).default("github"),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  HOST: z.string().default("127.0.0.1"),
  GITHUB_TOKEN: z
    .string({
      error: "required — read-only PAT; GitHub GraphQL has no anonymous access",
    })
    .min(1, "required — read-only PAT; GitHub GraphQL has no anonymous access"),
  GITHUB_GRAPHQL_URL: z.url().default("https://api.github.com/graphql"),
  ANTHROPIC_API_KEY: z.string().min(1).optional(),
  ANTHROPIC_MODEL: z.string().default("claude-opus-4-8"),
  CACHE_DB_PATH: z.string().default("data/cache.db"),
  CACHE_TTL_SECONDS: z.coerce.number().int().positive().default(600),
  MAX_WINDOW_DAYS: z.coerce.number().int().positive().max(366).default(180),
  LOG_LEVEL: z
    .enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"])
    .default("info"),
  /** Comma-separated owner/repo list for the background cache warmer. */
  SYNC_REPOS: z.string().default(""),
  SYNC_INTERVAL_SECONDS: z.coerce.number().int().min(60).default(900),
  /** Directory of built frontend assets to serve at / (set in Docker). */
  WEB_DIST: z.string().optional(),
});

export type Config = z.infer<typeof schema>;

export function loadConfig(env: NodeJS.ProcessEnv): Config {
  const parsed = schema.safeParse(env);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((i) => `${i.path.join(".")}: ${i.message}`)
      .join("; ");
    throw new Error(`Invalid configuration — ${issues}`);
  }
  return parsed.data;
}

/** Fail fast at boot on malformed SYNC_REPOS instead of skipping silently. */
export function parseSyncRepos(value: string): RepoRef[] {
  return value
    .split(",")
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0)
    .map((entry) => {
      const [owner, repo, ...rest] = entry.split("/");
      if (
        !owner ||
        !repo ||
        rest.length > 0 ||
        !OWNER_RE.test(owner) ||
        !REPO_RE.test(repo)
      ) {
        throw new Error(
          `Invalid configuration — SYNC_REPOS entry "${entry}" is not owner/repo`,
        );
      }
      return { owner, repo };
    });
}
