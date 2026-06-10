import { z } from "zod";

const schema = z.object({
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  HOST: z.string().default("127.0.0.1"),
  GITHUB_TOKEN: z
    .string({
      error: "required — read-only PAT; GitHub GraphQL has no anonymous access",
    })
    .min(1, "required — read-only PAT; GitHub GraphQL has no anonymous access"),
  GITHUB_GRAPHQL_URL: z.url().default("https://api.github.com/graphql"),
  ANTHROPIC_API_KEY: z.string().min(1).optional(),
  ANTHROPIC_MODEL: z.string().default("claude-sonnet-4-6"),
  CACHE_DB_PATH: z.string().default("data/cache.db"),
  CACHE_TTL_SECONDS: z.coerce.number().int().positive().default(600),
  MAX_WINDOW_DAYS: z.coerce.number().int().positive().max(366).default(180),
  LOG_LEVEL: z
    .enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"])
    .default("info"),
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
