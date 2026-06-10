import { AppError } from "../errors.js";

export interface RepoRef {
  owner: string;
  repo: string;
}

/** Calendar dates (YYYY-MM-DD), both ends inclusive — matching GitHub
 * search `from..to` semantics; commit history uses [fromT00:00:00Z,
 * toT23:59:59Z] so the two sources agree on the same window. */
export interface DateWindow {
  from: string;
  to: string;
}

export type ReviewState =
  | "APPROVED"
  | "CHANGES_REQUESTED"
  | "COMMENTED"
  | "DISMISSED"
  | "PENDING";

export interface CommitRow {
  sha: string;
  committedDate: string;
  login: string | null;
  authorName: string | null;
  additions: number;
  deletions: number;
  isBot: boolean;
}

export interface ReviewRow {
  state: ReviewState;
  submittedAt: string | null;
  login: string | null;
  isBot: boolean;
}

export interface PullRow {
  number: number;
  title: string;
  createdAt: string;
  mergedAt: string;
  additions: number;
  deletions: number;
  authorLogin: string | null;
  authorIsBot: boolean;
  reviews: ReviewRow[];
  reviewsTruncated: boolean;
}

export interface IssueRow {
  number: number;
  createdAt: string;
  closedAt: string;
  closedByLogin: string | null;
  closedByIsBot: boolean;
}

export interface RepoActivity {
  defaultBranch: string | null;
  commits: CommitRow[];
  pulls: PullRow[];
  issues: IssueRow[];
  truncated: { commits: boolean; pulls: boolean; issues: boolean };
}

export interface GitHubGateway {
  fetchActivity(ref: RepoRef, window: DateWindow): Promise<RepoActivity>;
}

export class RepoNotFoundError extends AppError {
  constructor(ref: RepoRef) {
    super(404, "Repository not found", `${ref.owner}/${ref.repo}`);
  }
}

export class UpstreamRateLimitedError extends AppError {
  constructor(readonly resetAt?: string) {
    super(
      503,
      "GitHub rate limit exhausted",
      resetAt ? `rate limit resets at ${resetAt}` : undefined,
    );
  }
}

export class UpstreamTimeoutError extends AppError {
  constructor() {
    super(504, "GitHub request timed out");
  }
}

export class UpstreamError extends AppError {
  constructor(detail: string) {
    super(502, "GitHub request failed", detail);
  }
}
