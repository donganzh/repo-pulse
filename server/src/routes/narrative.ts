import type { FastifyInstance } from "fastify";
import { AppError } from "../errors.js";
import type { GitHubGateway } from "../github/gateway.js";
import { computeInsights } from "../insights/compute.js";
import { formatIssues, validateEvidence } from "../llm/evidence.js";
import type { NarrativeGenerator } from "../llm/narrator.js";
import { parseRepoWindow, type WindowOptions } from "./window.js";

export interface NarrativeRouteDeps extends WindowOptions {
  gateway: GitHubGateway;
  narrator: NarrativeGenerator;
}

export function registerNarrativeRoute(
  app: FastifyInstance,
  deps: NarrativeRouteDeps,
): void {
  app.get("/api/v1/repos/:owner/:repo/narrative", async (req, reply) => {
    const { ref, window } = parseRepoWindow(req.params, req.query, deps);
    const activity = await deps.gateway.fetchActivity(ref, window);
    const insights = computeInsights(activity, {
      repoSlug: `${ref.owner}/${ref.repo}`,
      window,
      generatedAt: deps.now().toISOString(),
    });

    let narrative = await deps.narrator.generate(insights);
    let issues = validateEvidence(narrative, insights);
    if (issues.length > 0) {
      req.log.warn(
        { issues },
        "narrative failed evidence validation — retrying once",
      );
      narrative = await deps.narrator.generate(insights, formatIssues(issues));
      issues = validateEvidence(narrative, insights);
      if (issues.length > 0) {
        throw new AppError(
          502,
          "Narrative failed evidence validation",
          formatIssues(issues),
        );
      }
    }

    reply.header("cache-control", "no-store");
    return { ...narrative, insights };
  });
}
