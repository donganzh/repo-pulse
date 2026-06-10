import { describe, expect, it } from "vitest";
import { emptyActivity } from "../providers/fake.js";
import type { RepoActivity } from "../providers/types.js";
import { computeInsights } from "./compute.js";

const CTX = {
  repoSlug: "acme/rocket",
  window: { from: "2026-05-01", to: "2026-05-31" },
  generatedAt: "2026-06-09T12:00:00Z",
};

function commit(
  login: string | null,
  name: string,
  date: string,
  additions: number,
  deletions: number,
  isBot = false,
) {
  return {
    sha: `sha-${Math.abs(additions * 31 + deletions)}-${login ?? name}-${date}`,
    committedDate: date,
    login,
    authorName: name,
    additions,
    deletions,
    isBot,
  };
}

function review(
  login: string | null,
  state:
    | "APPROVED"
    | "CHANGES_REQUESTED"
    | "COMMENTED"
    | "DISMISSED"
    | "PENDING",
  isBot = false,
) {
  return { login, state, submittedAt: "2026-05-10T09:00:00Z", isBot };
}

/**
 * Hand-computed fixture. Expected values derived on paper, NOT from running
 * the code:
 * - human commits: alice 3 (adds 160 dels 30, 2 active days),
 *   bob 2 (adds 100 dels 10), Carol Smith (unlinked) 1 → total 6, authors 3
 * - bots: 2 commits, 1 review
 * - PR hours to merge: [12, 24, 96] → median 24, p90 96
 * - reviews (human, non-self): carol 3 (1 approval, 1 changes-requested,
 *   2 PRs), bob 1 (1 approval) → total 4, concentration 0.75
 * - issues closed: 3, hours [6, 24, 120] → median 24; closers: alice 2,
 *   ghost-closed issue counted but not attributed
 */
const richActivity: RepoActivity = {
  defaultBranch: "main",
  commits: [
    commit("alice", "Alice A", "2026-05-10T08:00:00Z", 100, 20),
    commit("alice", "Alice A", "2026-05-10T15:00:00Z", 50, 5),
    commit("alice", "Alice A", "2026-05-12T10:00:00Z", 10, 5),
    commit("bob", "Bob B", "2026-05-11T10:00:00Z", 40, 10),
    commit("bob", "Bob B", "2026-05-13T10:00:00Z", 60, 0),
    commit(null, "Carol Smith", "2026-05-14T10:00:00Z", 5, 1),
    commit(
      "dependabot[bot]",
      "dependabot[bot]",
      "2026-05-15T10:00:00Z",
      1,
      1,
      true,
    ),
    commit(
      "dependabot[bot]",
      "dependabot[bot]",
      "2026-05-16T10:00:00Z",
      1,
      1,
      true,
    ),
  ],
  pulls: [
    {
      number: 1,
      createdAt: "2026-05-09T00:00:00Z",
      mergedAt: "2026-05-10T00:00:00Z", // 24h
      authorLogin: "alice",
      authorIsBot: false,
      reviews: [
        review("bob", "APPROVED"),
        review("carol", "COMMENTED"),
        review("alice", "COMMENTED"), // self-review — excluded
        review("review-bot", "COMMENTED", true), // bot — excluded
      ],
      reviewsTruncated: false,
    },
    {
      number: 2,
      createdAt: "2026-05-10T00:00:00Z",
      mergedAt: "2026-05-14T00:00:00Z", // 96h
      authorLogin: "bob",
      authorIsBot: false,
      reviews: [
        review("carol", "APPROVED"),
        review("carol", "CHANGES_REQUESTED"),
      ],
      reviewsTruncated: true, // >50 reviews on this PR — must surface in meta
    },
    {
      number: 3,
      createdAt: "2026-05-01T00:00:00Z",
      mergedAt: "2026-05-01T12:00:00Z", // 12h
      authorLogin: "alice",
      authorIsBot: false,
      reviews: [],
      reviewsTruncated: false,
    },
  ],
  issues: [
    {
      number: 10,
      createdAt: "2026-05-01T00:00:00Z",
      closedAt: "2026-05-02T00:00:00Z", // 24h
      closedByLogin: "alice",
      closedByIsBot: false,
    },
    {
      number: 11,
      createdAt: "2026-05-01T00:00:00Z",
      closedAt: "2026-05-06T00:00:00Z", // 120h
      closedByLogin: "alice",
      closedByIsBot: false,
    },
    {
      number: 12,
      createdAt: "2026-05-03T00:00:00Z",
      closedAt: "2026-05-03T06:00:00Z", // 6h
      closedByLogin: null, // ghost
      closedByIsBot: false,
    },
  ],
  truncated: { commits: false, pulls: true, issues: false },
  stale: { prs: 3, issues: 5, thresholdDays: 14 },
};

describe("computeInsights", () => {
  it("buckets weekly trends as hand-derived and reconciles with totals", () => {
    const insights = computeInsights(richActivity, CTX);

    // 31-day window from 2026-05-01 → five 7-day buckets
    expect(insights.trends.bucket_days).toBe(7);
    expect(insights.trends.weekly).toEqual([
      {
        start: "2026-05-01",
        commits: 0,
        prs_merged: 1,
        issues_closed: 3,
        reviews: 0,
      },
      {
        start: "2026-05-08",
        commits: 6,
        prs_merged: 2,
        issues_closed: 0,
        reviews: 4,
      },
      {
        start: "2026-05-15",
        commits: 0,
        prs_merged: 0,
        issues_closed: 0,
        reviews: 0,
      },
      {
        start: "2026-05-22",
        commits: 0,
        prs_merged: 0,
        issues_closed: 0,
        reviews: 0,
      },
      {
        start: "2026-05-29",
        commits: 0,
        prs_merged: 0,
        issues_closed: 0,
        reviews: 0,
      },
    ]);

    // weekly sums must reconcile exactly with the headline totals
    const sum = (k: "commits" | "prs_merged" | "issues_closed" | "reviews") =>
      insights.trends.weekly.reduce((s, w) => s + w[k], 0);
    expect(sum("commits")).toBe(insights.contributors.total_commits);
    expect(sum("prs_merged")).toBe(insights.pr_flow.merged_count);
    expect(sum("issues_closed")).toBe(insights.issue_flow.closed_count);
    expect(sum("reviews")).toBe(insights.reviewers.total_reviews);
  });

  it("passes stale counts through with the threshold", () => {
    const insights = computeInsights(richActivity, CTX);
    expect(insights.stale).toEqual({
      open_prs: 3,
      open_issues: 5,
      threshold_days: 14,
    });
  });

  it("computes the full fixture exactly as hand-derived", () => {
    const insights = computeInsights(richActivity, CTX);

    expect(insights.repo).toBe("acme/rocket");
    expect(insights.period).toEqual({ from: "2026-05-01", to: "2026-05-31" });

    expect(insights.contributors.total_commits).toBe(6);
    expect(insights.contributors.total_authors).toBe(3);
    expect(insights.contributors.top).toEqual([
      {
        login: "alice",
        commits: 3,
        additions: 160,
        deletions: 30,
        active_days: 2,
      },
      {
        login: "bob",
        commits: 2,
        additions: 100,
        deletions: 10,
        active_days: 2,
      },
      {
        login: "Carol Smith",
        commits: 1,
        additions: 5,
        deletions: 1,
        active_days: 1,
      },
    ]);

    expect(insights.reviewers.total_reviews).toBe(4);
    expect(insights.reviewers.review_concentration).toBe(0.75);
    expect(insights.reviewers.top).toEqual([
      {
        login: "carol",
        reviews: 3,
        approvals: 1,
        changes_requested: 1,
        prs_reviewed: 2,
      },
      {
        login: "bob",
        reviews: 1,
        approvals: 1,
        changes_requested: 0,
        prs_reviewed: 1,
      },
    ]);

    expect(insights.pr_flow).toEqual({
      merged_count: 3,
      median_hours_to_merge: 24,
      p90_hours_to_merge: 96,
    });

    expect(insights.issue_flow).toEqual({
      closed_count: 3,
      median_hours_to_close: 24,
      top_closers: [{ login: "alice", closed: 2 }],
    });

    expect(insights.meta).toEqual({
      generated_at: "2026-06-09T12:00:00Z",
      default_branch: "main",
      truncated: { commits: false, pulls: true, issues: false, reviews: true },
      bots: { commits: 2, reviews: 1 },
    });
  });

  it("handles an empty window without NaN or nulls exploding", () => {
    const insights = computeInsights(emptyActivity(), CTX);

    expect(insights.contributors).toEqual({
      total_commits: 0,
      total_authors: 0,
      top: [],
    });
    expect(insights.reviewers).toEqual({
      total_reviews: 0,
      review_concentration: 0,
      top: [],
    });
    expect(insights.pr_flow).toEqual({
      merged_count: 0,
      median_hours_to_merge: null,
      p90_hours_to_merge: null,
    });
    expect(insights.issue_flow).toEqual({
      closed_count: 0,
      median_hours_to_close: null,
      top_closers: [],
    });
  });

  it("pins nearest-rank percentile behavior for even counts (lower middle)", () => {
    const activity: RepoActivity = {
      ...emptyActivity(),
      pulls: [
        {
          number: 1,
          createdAt: "2026-05-01T00:00:00Z",
          mergedAt: "2026-05-01T12:00:00Z", // 12h
          authorLogin: "a",
          authorIsBot: false,
          reviews: [],
          reviewsTruncated: false,
        },
        {
          number: 2,
          createdAt: "2026-05-02T00:00:00Z",
          mergedAt: "2026-05-03T00:00:00Z", // 24h
          authorLogin: "a",
          authorIsBot: false,
          reviews: [],
          reviewsTruncated: false,
        },
      ],
    };
    const insights = computeInsights(activity, CTX);
    expect(insights.pr_flow.median_hours_to_merge).toBe(12);
    expect(insights.pr_flow.p90_hours_to_merge).toBe(24);
  });

  it("breaks ranking ties deterministically by login", () => {
    const activity: RepoActivity = {
      ...emptyActivity(),
      commits: [
        commit("zoe", "Zoe", "2026-05-10T08:00:00Z", 1, 0),
        commit("amir", "Amir", "2026-05-11T08:00:00Z", 1, 0),
      ],
    };
    const insights = computeInsights(activity, CTX);
    expect(insights.contributors.top.map((c) => c.login)).toEqual([
      "amir",
      "zoe",
    ]);
  });

  it("caps leaderboards at 10 entries", () => {
    const commits = Array.from({ length: 13 }, (_, i) =>
      commit(
        `user${String(i).padStart(2, "0")}`,
        `U${i}`,
        "2026-05-10T08:00:00Z",
        i + 1,
        0,
      ),
    );
    const insights = computeInsights({ ...emptyActivity(), commits }, CTX);
    expect(insights.contributors.top).toHaveLength(10);
    expect(insights.contributors.total_authors).toBe(13);
    // 1 commit each → tie-break is login ascending
    expect(insights.contributors.top[0]?.login).toBe("user00");
  });
});
