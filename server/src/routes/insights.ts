import type { FastifyInstance } from "fastify";
import type { GitHubGateway } from "../github/gateway.js";
import { computeInsights } from "../insights/compute.js";
import { parseRepoWindow, type WindowOptions } from "./window.js";

export interface InsightsRouteDeps extends WindowOptions {
  gateway: GitHubGateway;
}

export function registerInsightsRoute(
  app: FastifyInstance,
  deps: InsightsRouteDeps,
): void {
  app.get("/api/v1/repos/:owner/:repo/insights", async (req, reply) => {
    const { ref, window } = parseRepoWindow(req.params, req.query, deps);
    const activity = await deps.gateway.fetchActivity(ref, window);
    const insights = computeInsights(activity, {
      repoSlug: `${ref.owner}/${ref.repo}`,
      window,
      generatedAt: deps.now().toISOString(),
    });
    reply.header("cache-control", "public, max-age=60");
    return insights;
  });
}
