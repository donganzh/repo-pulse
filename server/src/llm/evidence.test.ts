import { describe, expect, it } from "vitest";
import { computeInsights, type Insights } from "../insights/compute.js";
import { emptyActivity } from "../providers/fake.js";
import { validateEvidence } from "./evidence.js";
import type { Narrative } from "./narrator.js";

const insights: Insights = {
  ...computeInsights(emptyActivity(), {
    repoSlug: "acme/rocket",
    window: { from: "2026-05-01", to: "2026-05-31" },
    generatedAt: "2026-06-09T12:00:00Z",
  }),
  reviewers: {
    total_reviews: 40,
    review_concentration: 0.75,
    top: [
      {
        login: "carol",
        reviews: 30,
        approvals: 20,
        changes_requested: 4,
        prs_reviewed: 25,
      },
    ],
  },
  pr_flow: {
    merged_count: 12,
    median_hours_to_merge: 26.5,
    p90_hours_to_merge: 96.4,
  },
};

function narrativeWith(...evidence: Narrative["evidence"]): Narrative {
  return {
    narrative: "Test narrative.",
    hypothesis: { statement: "Test hypothesis.", confidence: 0.6 },
    evidence,
  };
}

describe("validateEvidence", () => {
  it("accepts evidence whose paths resolve and values match", () => {
    const issues = validateEvidence(
      narrativeWith(
        {
          claim: "review load is concentrated",
          metric_path: "reviewers.review_concentration",
          value: 0.75,
        },
        {
          claim: "carol leads reviews",
          metric_path: "reviewers.top[0].login",
          value: "carol",
        },
        {
          claim: "merge p90 is slow",
          metric_path: "pr_flow.p90_hours_to_merge",
          value: 96.4,
        },
      ),
      insights,
    );
    expect(issues).toEqual([]);
  });

  it("accepts small rounding within 1% but rejects real mismatches", () => {
    expect(
      validateEvidence(
        narrativeWith({
          claim: "p90",
          metric_path: "pr_flow.p90_hours_to_merge",
          value: 96,
        }),
        insights,
      ),
    ).toEqual([]);
    const issues = validateEvidence(
      narrativeWith({
        claim: "p90",
        metric_path: "pr_flow.p90_hours_to_merge",
        value: 80,
      }),
      insights,
    );
    expect(issues).toHaveLength(1);
    expect(issues[0]?.problem).toContain("does not match");
  });

  it("rejects paths that do not exist", () => {
    const issues = validateEvidence(
      narrativeWith({
        claim: "x",
        metric_path: "pr_flow.imaginary_metric",
        value: 1,
      }),
      insights,
    );
    expect(issues[0]?.problem).toContain("does not exist");
  });

  it("rejects out-of-range array indices and non-scalar targets", () => {
    const outOfRange = validateEvidence(
      narrativeWith({
        claim: "x",
        metric_path: "reviewers.top[5].login",
        value: "carol",
      }),
      insights,
    );
    expect(outOfRange[0]?.problem).toContain("does not exist");

    const nonScalar = validateEvidence(
      narrativeWith({
        claim: "x",
        metric_path: "reviewers.top",
        value: "carol",
      }),
      insights,
    );
    expect(nonScalar[0]?.problem).toContain("scalar");
  });

  it("rejects malicious or malformed paths without resolving them", () => {
    for (const path of [
      "__proto__.polluted",
      "a..b",
      "a[b]",
      "constructor.prototype",
    ]) {
      const issues = validateEvidence(
        narrativeWith({ claim: "x", metric_path: path, value: 1 }),
        insights,
      );
      expect(issues, path).toHaveLength(1);
    }
  });

  it("matches boolean metrics like truncation flags exactly", () => {
    const ok = validateEvidence(
      narrativeWith({
        claim: "commit data is complete",
        metric_path: "meta.truncated.commits",
        value: false,
      }),
      insights,
    );
    expect(ok).toEqual([]);
    const bad = validateEvidence(
      narrativeWith({
        claim: "x",
        metric_path: "meta.truncated.commits",
        value: true,
      }),
      insights,
    );
    expect(bad).toHaveLength(1);
  });

  it("matches null only against null metrics", () => {
    const ok = validateEvidence(
      narrativeWith({
        claim: "no issues closed",
        metric_path: "issue_flow.median_hours_to_close",
        value: null,
      }),
      insights,
    );
    expect(ok).toEqual([]);
    const bad = validateEvidence(
      narrativeWith({
        claim: "x",
        metric_path: "pr_flow.merged_count",
        value: null,
      }),
      insights,
    );
    expect(bad).toHaveLength(1);
  });
});
