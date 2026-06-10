import { computeInsights, type Insights } from "../insights/compute.js";
import type { ActivityProvider } from "../providers/types.js";
import { parseRepoWindow, type WindowOptions } from "./window.js";

export interface LoadDeps extends WindowOptions {
  provider: ActivityProvider;
}

/** Shared request pipeline: validate input → fetch activity → compute. */
export async function loadInsights(
  deps: LoadDeps,
  params: unknown,
  query: unknown,
): Promise<Insights> {
  const { ref, window } = parseRepoWindow(params, query, deps);
  const activity = await deps.provider.fetchActivity(ref, window);
  return computeInsights(activity, {
    repoSlug: `${ref.owner}/${ref.repo}`,
    window,
    generatedAt: deps.now().toISOString(),
  });
}
