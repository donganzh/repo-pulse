import type { GitHubGateway } from "../github/gateway.js";
import { computeInsights, type Insights } from "../insights/compute.js";
import { parseRepoWindow, type WindowOptions } from "./window.js";

export interface LoadDeps extends WindowOptions {
  gateway: GitHubGateway;
}

/** Shared request pipeline: validate input → fetch activity → compute. */
export async function loadInsights(
  deps: LoadDeps,
  params: unknown,
  query: unknown,
): Promise<Insights> {
  const { ref, window } = parseRepoWindow(params, query, deps);
  const activity = await deps.gateway.fetchActivity(ref, window);
  return computeInsights(activity, {
    repoSlug: `${ref.owner}/${ref.repo}`,
    window,
    generatedAt: deps.now().toISOString(),
  });
}
