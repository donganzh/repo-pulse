import { existsSync } from "node:fs";
import { buildApp } from "./app.js";
import { SqliteCache } from "./cache/sqlite.js";
import { loadConfig, parseSyncRepos } from "./config.js";
import { GitHubGraphQLGateway } from "./github/graphql.js";
import { ClaudeNarrator, UnconfiguredNarrator } from "./llm/claude.js";
import { SyncWorker } from "./sync/worker.js";

const config = loadConfig(process.env);
const syncRepos = parseSyncRepos(config.SYNC_REPOS);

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

const webDist =
  config.WEB_DIST && existsSync(config.WEB_DIST) ? config.WEB_DIST : undefined;

const app = buildApp({
  gateway,
  narrator,
  maxWindowDays: config.MAX_WINDOW_DAYS,
  logLevel: config.LOG_LEVEL,
  ...(webDist ? { webDist } : {}),
});

if (!config.ANTHROPIC_API_KEY) {
  app.log.warn("ANTHROPIC_API_KEY not set — /narrative will answer 503");
}
if (config.WEB_DIST && !webDist) {
  app.log.warn(
    { webDist: config.WEB_DIST },
    "WEB_DIST does not exist — UI not served",
  );
}

const worker = new SyncWorker({
  gateway,
  repos: syncRepos,
  intervalSeconds: config.SYNC_INTERVAL_SECONDS,
  windowDays: 30,
  logger: app.log,
});

const shutdown = async (signal: string) => {
  app.log.info({ signal }, "shutting down");
  worker.stop();
  await app.close();
  cache.close();
  process.exit(0);
};
process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));

app
  .listen({ port: config.PORT, host: config.HOST })
  .then(() => worker.start())
  .catch((err) => {
    app.log.error(err);
    process.exit(1);
  });
