import type { FastifyInstance } from "fastify";
import { type LoadDeps, loadInsights } from "./load.js";

export function registerInsightsRoute(
  app: FastifyInstance,
  deps: LoadDeps,
): void {
  app.get("/api/v1/repos/:owner/:repo/insights", async (req, reply) => {
    const insights = await loadInsights(deps, req.params, req.query);
    reply.header("cache-control", "public, max-age=60");
    return insights;
  });
}
