// Mirrors server/src/insights/compute.ts and server/src/llm/narrator.ts.

export interface ContributorStat {
  login: string;
  commits: number;
  additions: number;
  deletions: number;
  active_days: number;
}

export interface ReviewerStat {
  login: string;
  reviews: number;
  approvals: number;
  changes_requested: number;
  prs_reviewed: number;
}

export interface WeeklyBucket {
  start: string;
  commits: number;
  prs_merged: number;
  issues_closed: number;
  reviews: number;
}

export interface IssueCloser {
  login: string;
  closed: number;
}

export interface Insights {
  repo: string;
  period: { from: string; to: string };
  contributors: {
    total_commits: number;
    total_authors: number;
    top: ContributorStat[];
  };
  reviewers: {
    total_reviews: number;
    /** Top reviewer's share of all reviews (0..1) — a bus-factor signal. */
    review_concentration: number;
    top: ReviewerStat[];
  };
  pr_flow: {
    merged_count: number;
    median_hours_to_merge: number | null;
    p90_hours_to_merge: number | null;
  };
  issue_flow: {
    closed_count: number;
    median_hours_to_close: number | null;
    top_closers: IssueCloser[];
  };
  trends: {
    bucket_days: number;
    weekly: WeeklyBucket[];
  };
  stale: {
    open_prs: number;
    open_issues: number;
    threshold_days: number;
  };
  meta: {
    generated_at: string;
    default_branch: string | null;
    truncated: {
      commits: boolean;
      pulls: boolean;
      issues: boolean;
      reviews: boolean;
    };
    bots: { commits: number; reviews: number };
  };
}

export interface EvidenceItem {
  claim: string;
  /** Path into the insights payload, e.g. "reviewers.top[0].reviews". */
  metric_path: string;
  value: number | string | boolean | null;
}

export interface Narrative {
  narrative: string;
  hypothesis: { statement: string; confidence: number };
  evidence: EvidenceItem[];
}

export type NarrativeResponse = Narrative & { insights: Insights };

/** problem+json error body, per server/src/errors.ts. */
export interface Problem {
  title: string;
  status: number;
  detail?: string;
}
