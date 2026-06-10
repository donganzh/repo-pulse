import { buildApp } from "./app.js";
import { SqliteCache } from "./cache/sqlite.js";
import { loadConfig } from "./config.js";
import { GitHubGraphQLGateway } from "./github/graphql.js";
import { ClaudeNarrator, UnconfiguredNarrator } from "./llm/claude.js";

const config = loadConfig(process.env);

const cache = new SqliteCache(config.CACHE_DB_PATH, config.CACHE_TTL_SECONDS);
const gateway = new GitHubGraphQLGateway({
  token: config.GITHUB_TOKEN,
  endpoint: config.GITHUB_GRAPHQL_URL,
  cache,
});
const narrator = config.ANTHROPIC_API_KEY
  ? new ClaudeNarrator({
      apiKey: config.ANTHROPIC_API_KEY,
      model: config.ANTHROPIC_MODEL,
    })
  : new UnconfiguredNarrator();

const app = buildApp({
  gateway,
  narrator,
  maxWindowDays: config.MAX_WINDOW_DAYS,
  logLevel: config.LOG_LEVEL,
});

if (!config.ANTHROPIC_API_KEY) {
  app.log.warn("ANTHROPIC_API_KEY not set — /narrative will answer 503");
}

const shutdown = async (signal: string) => {
  app.log.info({ signal }, "shutting down");
  await app.close();
  cache.close();
  process.exit(0);
};
process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));

app.listen({ port: config.PORT, host: config.HOST }).catch((err) => {
  app.log.error(err);
  process.exit(1);
});
