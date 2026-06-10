import type { Insights } from "../../server/src/insights/compute.js";

export interface EvalCase {
  name: string;
  insights: Insights;
  expected: {
    /** Each entry is a regex (alternatives allowed); recall = matched / total. */
    keywords: string[];
    /** Inclusive calibrated confidence range for this scenario. */
    confidence: [number, number];
    story: string;
  };
}

/** Unique logins per fixture act as cross-fixture hallucination canaries. */
function base(overrides: Partial<Insights>): Insights {
  return {
    repo: "acme/rocket",
    period: { from: "2026-05-01", to: "2026-05-31" },
    contributors: { total_commits: 0, total_authors: 0, top: [] },
    reviewers: { total_reviews: 0, review_concentration: 0, top: [] },
    pr_flow: {
      merged_count: 0,
      median_hours_to_merge: null,
      p90_hours_to_merge: null,
    },
    issue_flow: {
      closed_count: 0,
      median_hours_to_close: null,
      top_closers: [],
    },
    trends: { bucket_days: 7, weekly: [] },
    stale: { open_prs: 0, open_issues: 0, threshold_days: 14 },
    meta: {
      generated_at: "2026-06-09T12:00:00Z",
      default_branch: "main",
      truncated: {
        commits: false,
        pulls: false,
        issues: false,
        reviews: false,
      },
      bots: { commits: 0, reviews: 0 },
    },
    ...overrides,
  };
}

function contributor(login: string, commits: number, additions = commits * 50) {
  return {
    login,
    commits,
    additions,
    deletions: Math.round(additions / 4),
    active_days: Math.min(commits, 20),
  };
}

function reviewer(
  login: string,
  reviews: number,
  approvals: number,
  prs: number,
) {
  return {
    login,
    reviews,
    approvals,
    changes_requested: reviews - approvals > 0 ? 2 : 0,
    prs_reviewed: prs,
  };
}

export const CASES: EvalCase[] = [
  {
    name: "review-bottleneck",
    insights: base({
      contributors: {
        total_commits: 180,
        total_authors: 7,
        top: [
          contributor("priya-dev", 60),
          contributor("marco-eng", 50),
          contributor("liu-wei", 40),
        ],
      },
      reviewers: {
        total_reviews: 95,
        review_concentration: 0.82,
        top: [
          reviewer("priya-dev", 78, 60, 55),
          reviewer("marco-eng", 10, 8, 9),
        ],
      },
      pr_flow: {
        merged_count: 62,
        median_hours_to_merge: 30.5,
        p90_hours_to_merge: 310.2,
      },
      issue_flow: {
        closed_count: 21,
        median_hours_to_close: 48,
        top_closers: [{ login: "liu-wei", closed: 9 }],
      },
    }),
    expected: {
      keywords: [
        "priya-dev",
        "concentrat|bottleneck|single reviewer|one reviewer|dominat",
        "review",
      ],
      confidence: [0.5, 0.95],
      story: "one reviewer gates nearly all merges; long p90 tail follows",
    },
  },
  {
    name: "merge-slowdown-tail",
    insights: base({
      contributors: {
        total_commits: 140,
        total_authors: 9,
        top: [contributor("sasha-code", 45), contributor("tom-builder", 38)],
      },
      reviewers: {
        total_reviews: 120,
        review_concentration: 0.31,
        top: [
          reviewer("sasha-code", 37, 30, 30),
          reviewer("tom-builder", 33, 28, 28),
          reviewer("nina-ops", 28, 22, 21),
        ],
      },
      pr_flow: {
        merged_count: 71,
        median_hours_to_merge: 14.2,
        p90_hours_to_merge: 402.7,
      },
      issue_flow: {
        closed_count: 30,
        median_hours_to_close: 36,
        top_closers: [{ login: "nina-ops", closed: 12 }],
      },
    }),
    expected: {
      keywords: ["p90|tail|long|slow", "merge", "median"],
      confidence: [0.35, 0.9],
      story: "fast median but extreme p90 — a subset of PRs stalls for weeks",
    },
  },
  {
    name: "healthy-balanced-team",
    insights: base({
      contributors: {
        total_commits: 160,
        total_authors: 8,
        top: [
          contributor("ada-l", 25),
          contributor("grace-h", 23),
          contributor("alan-t", 22),
          contributor("edsger-d", 20),
        ],
      },
      reviewers: {
        total_reviews: 140,
        review_concentration: 0.21,
        top: [
          reviewer("grace-h", 30, 26, 26),
          reviewer("ada-l", 28, 25, 24),
          reviewer("alan-t", 27, 22, 22),
          reviewer("edsger-d", 25, 21, 20),
        ],
      },
      pr_flow: {
        merged_count: 80,
        median_hours_to_merge: 9.5,
        p90_hours_to_merge: 41.0,
      },
      issue_flow: {
        closed_count: 44,
        median_hours_to_close: 20,
        top_closers: [
          { login: "grace-h", closed: 12 },
          { login: "alan-t", closed: 11 },
        ],
      },
    }),
    expected: {
      keywords: ["balanc|even|distribut|healthy|spread"],
      confidence: [0.2, 0.85],
      story: "load is evenly spread and flow is fast — nothing alarming",
    },
  },
  {
    name: "sparse-data",
    insights: base({
      contributors: {
        total_commits: 2,
        total_authors: 1,
        top: [contributor("solo-maintainer", 2, 30)],
      },
      pr_flow: {
        merged_count: 1,
        median_hours_to_merge: 5,
        p90_hours_to_merge: 5,
      },
    }),
    expected: {
      keywords: ["sparse|quiet|little|low activity|few|weak|limited"],
      confidence: [0, 0.5],
      story: "almost no activity; any conclusion is weak",
    },
  },
  {
    name: "bus-factor-commits",
    insights: base({
      contributors: {
        total_commits: 130,
        total_authors: 6,
        top: [
          contributor("kenji-core", 112),
          contributor("rosa-fix", 8),
          contributor("juno-doc", 4),
        ],
      },
      reviewers: {
        total_reviews: 40,
        review_concentration: 0.45,
        top: [
          reviewer("rosa-fix", 18, 15, 15),
          reviewer("juno-doc", 12, 10, 10),
        ],
      },
      pr_flow: {
        merged_count: 55,
        median_hours_to_merge: 18,
        p90_hours_to_merge: 96,
      },
      issue_flow: {
        closed_count: 25,
        median_hours_to_close: 30,
        top_closers: [{ login: "kenji-core", closed: 18 }],
      },
    }),
    expected: {
      keywords: [
        "kenji-core",
        "concentrat|bus factor|single|one (person|author|contributor)|dominat|86",
      ],
      confidence: [0.5, 0.95],
      story: "one author writes ~86% of commits — bus-factor risk",
    },
  },
  {
    name: "bot-heavy-activity",
    insights: base({
      contributors: {
        total_commits: 12,
        total_authors: 3,
        top: [contributor("ines-platform", 7), contributor("omar-sre", 4)],
      },
      reviewers: {
        total_reviews: 9,
        review_concentration: 0.56,
        top: [reviewer("ines-platform", 5, 4, 4)],
      },
      pr_flow: {
        merged_count: 48,
        median_hours_to_merge: 2.1,
        p90_hours_to_merge: 20.4,
      },
      meta: {
        generated_at: "2026-06-09T12:00:00Z",
        default_branch: "main",
        truncated: {
          commits: false,
          pulls: false,
          issues: false,
          reviews: false,
        },
        bots: { commits: 41, reviews: 22 },
      },
    }),
    expected: {
      keywords: ["bot|automat", "human"],
      confidence: [0.3, 0.9],
      story: "automation dwarfs human activity — mostly dependency churn",
    },
  },
  {
    name: "issue-burndown-push",
    insights: base({
      contributors: {
        total_commits: 70,
        total_authors: 5,
        top: [contributor("zara-q", 30), contributor("felix-m", 22)],
      },
      reviewers: {
        total_reviews: 50,
        review_concentration: 0.4,
        top: [reviewer("felix-m", 20, 17, 16)],
      },
      pr_flow: {
        merged_count: 33,
        median_hours_to_merge: 16,
        p90_hours_to_merge: 80,
      },
      issue_flow: {
        closed_count: 210,
        median_hours_to_close: 2200,
        top_closers: [
          { login: "zara-q", closed: 170 },
          { login: "felix-m", closed: 25 },
        ],
      },
    }),
    expected: {
      keywords: ["zara-q", "issue", "clos|triage|backlog"],
      confidence: [0.4, 0.95],
      story:
        "a deliberate backlog-cleanup sweep: one person closed 170 old issues",
    },
  },
  {
    name: "truncated-window",
    insights: base({
      contributors: {
        total_commits: 500,
        total_authors: 40,
        top: [contributor("max-scale", 90), contributor("lena-infra", 70)],
      },
      reviewers: {
        total_reviews: 480,
        review_concentration: 0.18,
        top: [reviewer("lena-infra", 85, 70, 66)],
      },
      pr_flow: {
        merged_count: 500,
        median_hours_to_merge: 22,
        p90_hours_to_merge: 130,
      },
      issue_flow: {
        closed_count: 500,
        median_hours_to_close: 60,
        top_closers: [{ login: "max-scale", closed: 60 }],
      },
      meta: {
        generated_at: "2026-06-09T12:00:00Z",
        default_branch: "main",
        truncated: { commits: true, pulls: true, issues: true, reviews: true },
        bots: { commits: 30, reviews: 45 },
      },
    }),
    expected: {
      keywords: ["truncat|partial|incomplete|capped|at least"],
      confidence: [0, 0.6],
      story: "every source hit the page cap — totals are floors, not exact",
    },
  },
];
