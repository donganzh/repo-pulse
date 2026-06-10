import type { QueryCache } from "../cache/sqlite.js";
import type { Config } from "../config.js";
import { GitHubProvider } from "../github/graphql.js";
import type { ActivityProvider } from "./types.js";

/**
 * Adding the next integration: implement ActivityProvider (one method —
 * map the source's data onto RepoActivity rows), extend the PROVIDER enum
 * in config.ts, add a case here. Routes, metrics, narrative, and UI are
 * provider-agnostic and stay untouched.
 */
export function createProvider(
  config: Config,
  cache: QueryCache,
): ActivityProvider {
  switch (config.PROVIDER) {
    case "github":
      return new GitHubProvider({
        token: config.GITHUB_TOKEN,
        endpoint: config.GITHUB_GRAPHQL_URL,
        cache,
      });
  }
}
