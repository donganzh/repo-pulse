import type { DateWindow, RepoActivity } from "../providers/types.js";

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
    top_closers: Array<{ login: string; closed: number }>;
  };
  trends: {
    bucket_days: number;
    /** 7-day buckets from period.from; sums reconcile with the headline
     * totals exactly (same bot/self-review filters). */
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
      /** True when any PR in the window had more reviews than were fetched. */
      reviews: boolean;
    };
    bots: { commits: number; reviews: number };
  };
}

export interface WeeklyBucket {
  start: string;
  commits: number;
  prs_merged: number;
  issues_closed: number;
  reviews: number;
}

export interface ComputeContext {
  repoSlug: string;
  window: DateWindow;
  generatedAt: string;
}

const TOP_N = 10;
const DAY_MS = 86_400_000;
const BUCKET_DAYS = 7;

function hoursBetween(fromIso: string, toIso: string): number {
  const ms = new Date(toIso).getTime() - new Date(fromIso).getTime();
  return Math.round((ms / 3_600_000) * 10) / 10;
}

/** Nearest-rank percentile on a pre-sorted ascending array. */
function percentile(sortedAsc: number[], p: number): number | null {
  if (sortedAsc.length === 0) return null;
  const idx = Math.ceil(p * sortedAsc.length) - 1;
  return sortedAsc[Math.max(0, idx)] ?? null;
}

/** Shared with the reviewer stats so trend sums reconcile with totals. */
function countsAsReview(
  pull: RepoActivity["pulls"][number],
  review: RepoActivity["pulls"][number]["reviews"][number],
): boolean {
  return (
    review.state !== "PENDING" &&
    !review.isBot &&
    review.login !== null &&
    review.login !== pull.authorLogin
  );
}

function computeTrends(
  activity: RepoActivity,
  window: DateWindow,
): WeeklyBucket[] {
  const fromMs = new Date(`${window.from}T00:00:00Z`).getTime();
  const toMs = new Date(`${window.to}T00:00:00Z`).getTime();
  const spanDays = (toMs - fromMs) / DAY_MS + 1;
  const bucketCount = Math.ceil(spanDays / BUCKET_DAYS);

  const buckets: WeeklyBucket[] = Array.from(
    { length: bucketCount },
    (_, i) => ({
      start: new Date(fromMs + i * BUCKET_DAYS * DAY_MS)
        .toISOString()
        .slice(0, 10),
      commits: 0,
      prs_merged: 0,
      issues_closed: 0,
      reviews: 0,
    }),
  );

  // Upstream already filters to the window; clamping is a belt against
  // boundary timestamps so reconciliation with totals can never drift.
  const bucketAt = (iso: string): WeeklyBucket => {
    const idx = Math.floor(
      (new Date(iso).getTime() - fromMs) / (BUCKET_DAYS * DAY_MS),
    );
    return buckets[Math.min(Math.max(idx, 0), bucketCount - 1)] as WeeklyBucket;
  };

  for (const c of activity.commits) {
    if (!c.isBot) bucketAt(c.committedDate).commits++;
  }
  for (const pull of activity.pulls) {
    bucketAt(pull.mergedAt).prs_merged++;
    for (const r of pull.reviews) {
      if (countsAsReview(pull, r)) {
        bucketAt(r.submittedAt ?? pull.mergedAt).reviews++;
      }
    }
  }
  for (const issue of activity.issues) {
    bucketAt(issue.closedAt).issues_closed++;
  }
  return buckets;
}

function topBy<T>(
  items: T[],
  primary: (item: T) => number,
  login: (item: T) => string,
): T[] {
  return [...items]
    .sort((a, b) => primary(b) - primary(a) || login(a).localeCompare(login(b)))
    .slice(0, TOP_N);
}

export function computeInsights(
  activity: RepoActivity,
  ctx: ComputeContext,
): Insights {
  // Contributors — humans only; unlinked authors keyed by git name.
  const contributors = new Map<
    string,
    ContributorStat & { days: Set<string> }
  >();
  let botCommits = 0;
  let humanCommits = 0;
  for (const c of activity.commits) {
    if (c.isBot) {
      botCommits++;
      continue;
    }
    humanCommits++;
    const identity = c.login ?? c.authorName ?? "unknown";
    const entry = contributors.get(identity) ?? {
      login: identity,
      commits: 0,
      additions: 0,
      deletions: 0,
      active_days: 0,
      days: new Set<string>(),
    };
    entry.commits++;
    entry.additions += c.additions;
    entry.deletions += c.deletions;
    entry.days.add(c.committedDate.slice(0, 10));
    contributors.set(identity, entry);
  }
  const contributorStats = [...contributors.values()].map(
    ({ days, ...stat }) => ({ ...stat, active_days: days.size }),
  );

  // Reviewers — bot reviews and self-reviews excluded, PENDING not submitted.
  const reviewers = new Map<string, ReviewerStat & { prs: Set<number> }>();
  let botReviews = 0;
  let totalReviews = 0;
  for (const pull of activity.pulls) {
    for (const r of pull.reviews) {
      if (r.state === "PENDING") continue;
      if (r.isBot) {
        botReviews++;
        continue;
      }
      // login re-checked for the type narrowing countsAsReview can't provide
      if (!countsAsReview(pull, r) || r.login === null) continue;
      totalReviews++;
      const entry = reviewers.get(r.login) ?? {
        login: r.login,
        reviews: 0,
        approvals: 0,
        changes_requested: 0,
        prs_reviewed: 0,
        prs: new Set<number>(),
      };
      entry.reviews++;
      if (r.state === "APPROVED") entry.approvals++;
      if (r.state === "CHANGES_REQUESTED") entry.changes_requested++;
      entry.prs.add(pull.number);
      reviewers.set(r.login, entry);
    }
  }
  const reviewerStats = [...reviewers.values()].map(({ prs, ...stat }) => ({
    ...stat,
    prs_reviewed: prs.size,
  }));
  const maxReviews = reviewerStats.reduce((m, r) => Math.max(m, r.reviews), 0);

  const mergeHours = activity.pulls
    .map((p) => hoursBetween(p.createdAt, p.mergedAt))
    .sort((a, b) => a - b);

  const closeHours = activity.issues
    .map((i) => hoursBetween(i.createdAt, i.closedAt))
    .sort((a, b) => a - b);

  const closers = new Map<string, number>();
  for (const issue of activity.issues) {
    if (issue.closedByLogin === null || issue.closedByIsBot) continue;
    closers.set(
      issue.closedByLogin,
      (closers.get(issue.closedByLogin) ?? 0) + 1,
    );
  }
  const closerStats = [...closers.entries()].map(([login, closed]) => ({
    login,
    closed,
  }));

  return {
    repo: ctx.repoSlug,
    period: { from: ctx.window.from, to: ctx.window.to },
    contributors: {
      total_commits: humanCommits,
      total_authors: contributorStats.length,
      top: topBy(
        contributorStats,
        (c) => c.commits,
        (c) => c.login,
      ),
    },
    reviewers: {
      total_reviews: totalReviews,
      review_concentration:
        totalReviews === 0
          ? 0
          : Math.round((maxReviews / totalReviews) * 1000) / 1000,
      top: topBy(
        reviewerStats,
        (r) => r.reviews,
        (r) => r.login,
      ),
    },
    pr_flow: {
      merged_count: activity.pulls.length,
      median_hours_to_merge: percentile(mergeHours, 0.5),
      p90_hours_to_merge: percentile(mergeHours, 0.9),
    },
    issue_flow: {
      closed_count: activity.issues.length,
      median_hours_to_close: percentile(closeHours, 0.5),
      top_closers: topBy(
        closerStats,
        (c) => c.closed,
        (c) => c.login,
      ),
    },
    trends: {
      bucket_days: BUCKET_DAYS,
      weekly: computeTrends(activity, ctx.window),
    },
    stale: {
      open_prs: activity.stale.prs,
      open_issues: activity.stale.issues,
      threshold_days: activity.stale.thresholdDays,
    },
    meta: {
      generated_at: ctx.generatedAt,
      default_branch: activity.defaultBranch,
      truncated: {
        ...activity.truncated,
        reviews: activity.pulls.some((p) => p.reviewsTruncated),
      },
      bots: { commits: botCommits, reviews: botReviews },
    },
  };
}
