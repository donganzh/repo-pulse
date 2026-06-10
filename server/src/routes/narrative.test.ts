import { describe, expect, it } from "vitest";
import { buildApp } from "../app.js";
import { FakeNarrator } from "../llm/fake.js";
import type { Narrative } from "../llm/narrator.js";
import { FakeActivityProvider } from "../providers/fake.js";

const NOW = () => new Date("2026-06-09T15:00:00Z");
const URL = "/api/v1/repos/acme/rocket/narrative?from=2026-05-01&to=2026-05-31";

const validNarrative: Narrative = {
  narrative: "Quiet period with no merged PRs.",
  hypothesis: { statement: "Team focus was elsewhere.", confidence: 0.4 },
  evidence: [
    { claim: "no PRs merged", metric_path: "pr_flow.merged_count", value: 0 },
  ],
};

const invalidNarrative: Narrative = {
  narrative: "Busy period.",
  hypothesis: { statement: "Big release.", confidence: 0.9 },
  evidence: [
    {
      claim: "many PRs merged",
      metric_path: "pr_flow.merged_count",
      value: 250,
    },
  ],
};

function appWith(narrator: FakeNarrator) {
  return buildApp({
    provider: new FakeActivityProvider(),
    narrator,
    now: NOW,
    logLevel: "silent",
  });
}

describe("GET /api/v1/repos/:owner/:repo/narrative", () => {
  it("returns the narrative with the underlying insights embedded", async () => {
    const narrator = new FakeNarrator(validNarrative);
    const res = await appWith(narrator).inject({ method: "GET", url: URL });

    expect(res.statusCode).toBe(200);
    expect(res.headers["cache-control"]).toBe("no-store");
    const body = res.json();
    expect(body.narrative).toBe(validNarrative.narrative);
    expect(body.hypothesis.confidence).toBe(0.4);
    expect(body.insights.repo).toBe("acme/rocket");
    expect(narrator.calls).toHaveLength(1);
    expect(narrator.calls[0]?.feedback).toBeUndefined();
  });

  it("retries once with validation feedback, then succeeds", async () => {
    const narrator = new FakeNarrator(invalidNarrative, validNarrative);
    const res = await appWith(narrator).inject({ method: "GET", url: URL });

    expect(res.statusCode).toBe(200);
    expect(narrator.calls).toHaveLength(2);
    expect(narrator.calls[1]?.feedback).toContain("pr_flow.merged_count");
    expect(narrator.calls[1]?.feedback).toContain("250");
  });

  it("fails loud with 502 when the retry is still unfaithful", async () => {
    const narrator = new FakeNarrator(invalidNarrative, invalidNarrative);
    const res = await appWith(narrator).inject({ method: "GET", url: URL });

    expect(res.statusCode).toBe(502);
    expect(res.headers["content-type"]).toContain("application/problem+json");
    expect(res.json().title).toBe("Narrative failed evidence validation");
    expect(narrator.calls).toHaveLength(2);
  });

  it("maps narrator failures: AppError keeps its status, unknown errors hide internals", async () => {
    const { AppError } = await import("../errors.js");
    const limited = new FakeNarrator(
      new AppError(503, "Anthropic rate limit exhausted"),
    );
    const res503 = await appWith(limited).inject({ method: "GET", url: URL });
    expect(res503.statusCode).toBe(503);
    expect(res503.json().title).toBe("Anthropic rate limit exhausted");

    const broken = new FakeNarrator(new Error("sdk blew up: secret detail"));
    const res500 = await appWith(broken).inject({ method: "GET", url: URL });
    expect(res500.statusCode).toBe(500);
    expect(res500.body).not.toContain("secret detail");
  });

  it("answers 503 when no ANTHROPIC_API_KEY is configured", async () => {
    const app = buildApp({
      provider: new FakeActivityProvider(),
      now: NOW,
      logLevel: "silent",
    });
    const res = await app.inject({ method: "GET", url: URL });

    expect(res.statusCode).toBe(503);
    expect(res.json().detail).toContain("ANTHROPIC_API_KEY");
  });
});
